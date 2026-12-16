import { isRecord } from "@itonox/core/guards";
import { buildGoogleMapsUrl, sanitizeExternalUrl } from "../parse";
import type { AnalyzedLocation } from "../types";

const USER_AGENT = "Nox-Instagram-Extension/0.1 (local desktop note app)";

async function fetchJsonWithTimeout(
  url: string,
  signal: AbortSignal,
  timeoutMs = 5000,
): Promise<unknown> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

async function fetchHtmlOgImage(
  pageUrl: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  const safe = sanitizeExternalUrl(pageUrl);
  if (!safe) return undefined;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const resp = await fetch(safe, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      signal: controller.signal,
    });
    if (!resp.ok) return undefined;
    const html = (await resp.text()).slice(0, 60_000);
    const match =
      /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i.exec(
        html,
      ) ??
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i.exec(
        html,
      );
    if (!match?.[1]) return undefined;
    return sanitizeExternalUrl(new URL(match[1], safe).href);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

/** Geocode a location via free OpenStreetMap Nominatim (also retrieves website/image tags). */
async function geocodeLocation(
  loc: AnalyzedLocation,
  signal: AbortSignal,
): Promise<{
  lat: number;
  lng: number;
  address?: string;
  website?: string;
  osmImage?: string;
} | null> {
  const query = [loc.name, loc.address, loc.city, loc.country]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(", ");
  if (!query) return null;
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&extratags=1&q=${encodeURIComponent(query)}`;
  const data = await fetchJsonWithTimeout(url, signal);
  if (!Array.isArray(data) || !data.length || !isRecord(data[0])) return null;
  const lat = Number(data[0].lat);
  const lng = Number(data[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const address =
    typeof data[0].display_name === "string" ? data[0].display_name : undefined;
  const extra = isRecord(data[0].extratags) ? data[0].extratags : undefined;
  const website =
    typeof extra?.website === "string"
      ? extra.website
      : typeof extra?.url === "string"
        ? extra.url
        : undefined;
  const osmImage =
    typeof extra?.image === "string" ? sanitizeExternalUrl(extra.image) : undefined;
  return { lat, lng, address, website, osmImage };
}

/** Search Wikipedia (fuzzy search + pageimages) for a photo of the place. */
async function searchWikipediaImage(
  loc: AnalyzedLocation,
  signal: AbortSignal,
): Promise<string | undefined> {
  const query = [loc.name, loc.city].filter(Boolean).join(" ").trim();
  if (!query) return undefined;
  const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    query,
  )}&gsrlimit=3&prop=pageimages&pithumbsize=800&format=json`;
  const data = await fetchJsonWithTimeout(url, signal, 4500);
  const pages =
    isRecord(data) && isRecord(data.query) && isRecord(data.query.pages)
      ? Object.values(data.query.pages)
      : [];
  for (const page of pages) {
    if (!isRecord(page) || !isRecord(page.thumbnail)) continue;
    const src = sanitizeExternalUrl(
      typeof page.thumbnail.source === "string" ? page.thumbnail.source : undefined,
    );
    if (src && !/\.svg($|\?)/i.test(src)) return src;
  }
  return undefined;
}

/** Search Wikimedia Commons for a real photo matching the location name + city. */
async function searchWikimediaCommonsImage(
  loc: AnalyzedLocation,
  signal: AbortSignal,
): Promise<string | undefined> {
  const query = [loc.name, loc.city].filter(Boolean).join(" ").trim();
  if (!query) return undefined;
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    query,
  )}&gsrlimit=5&prop=imageinfo&iiprop=url|mime&iiurlwidth=800&format=json`;
  const data = await fetchJsonWithTimeout(url, signal, 4500);
  const pages =
    isRecord(data) && isRecord(data.query) && isRecord(data.query.pages)
      ? Object.values(data.query.pages)
      : [];
  for (const page of pages) {
    if (!isRecord(page) || !Array.isArray(page.imageinfo)) continue;
    const info = isRecord(page.imageinfo[0]) ? page.imageinfo[0] : undefined;
    const mime = typeof info?.mime === "string" ? info.mime : "";
    if (!/^image\/(jpeg|png|webp)$/i.test(mime)) continue;
    const thumb = sanitizeExternalUrl(
      typeof info?.thumburl === "string"
        ? info.thumburl
        : typeof info?.url === "string"
          ? info.url
          : undefined,
    );
    if (thumb) return thumb;
  }
  return undefined;
}

/**
 * Enrich extracted locations with coordinates (Nominatim fallback) and a
 * preview image:
 * 1. Verified `imageUrl` from AI/web search
 * 2. OpenStreetMap `image` tag or official website `og:image`
 * 3. Wikipedia / Wikimedia Commons online photo search
 * 4. Video screenshot saved into Nox's shared asset library (`itonox://assets/<sha256>.jpg`)
 */
export async function enrichLocations(
  locations: AnalyzedLocation[],
  videoFramesBase64: readonly string[],
  signal: AbortSignal,
  saveSharedAsset?: (data: Uint8Array, mimeType: string) => Promise<string>,
): Promise<AnalyzedLocation[]> {
  let savedScreenshotUrl: string | undefined;
  const getVideoScreenshotUrl = async (): Promise<string | undefined> => {
    if (savedScreenshotUrl) return savedScreenshotUrl;
    if (!videoFramesBase64.length) return undefined;
    const frameBase64 = videoFramesBase64[Math.floor(videoFramesBase64.length / 2)];
    if (saveSharedAsset) {
      try {
        const assetFilename = await saveSharedAsset(
          Buffer.from(frameBase64, "base64"),
          "image/jpeg",
        );
        savedScreenshotUrl = `itonox://assets/${assetFilename}`;
        return savedScreenshotUrl;
      } catch {
        // Fall through to inline data URL if asset write fails.
      }
    }
    savedScreenshotUrl = `data:image/jpeg;base64,${frameBase64}`;
    return savedScreenshotUrl;
  };

  const enriched: AnalyzedLocation[] = [];
  for (const loc of locations) {
    if (signal.aborted) {
      enriched.push(loc);
      continue;
    }
    let lat = loc.lat;
    let lng = loc.lng;
    let address = loc.address;
    let osmWebsite: string | undefined;
    let osmImage: string | undefined;

    if (lat === undefined || lng === undefined || !loc.imageUrl) {
      const geo = await geocodeLocation(loc, signal);
      if (geo) {
        if (lat === undefined || lng === undefined) {
          lat = geo.lat;
          lng = geo.lng;
        }
        if (!address && geo.address) address = geo.address;
        osmWebsite = geo.website;
        osmImage = geo.osmImage;
      }
    }

    let imageUrl = sanitizeExternalUrl(loc.imageUrl) ?? osmImage;
    if (!imageUrl && osmWebsite) {
      imageUrl = await fetchHtmlOgImage(osmWebsite, signal);
    }
    if (!imageUrl) {
      imageUrl = await searchWikipediaImage(loc, signal);
    }
    if (!imageUrl) {
      imageUrl = await searchWikimediaCommonsImage(loc, signal);
    }
    // Fallback: save video screenshot to Nox's shared asset library (never expires, keeps .md clean).
    if (!imageUrl) {
      imageUrl = await getVideoScreenshotUrl();
    }

    const updated: AnalyzedLocation = {
      ...loc,
      ...(lat !== undefined && { lat }),
      ...(lng !== undefined && { lng }),
      ...(address && { address }),
      ...(imageUrl && { imageUrl }),
    };
    if (!updated.mapsUrl) {
      updated.mapsUrl = buildGoogleMapsUrl(updated);
    }
    enriched.push(updated);
  }
  return enriched;
}
