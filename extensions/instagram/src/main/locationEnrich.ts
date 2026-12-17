import { isRecord } from "@itonox/core/guards";
import { buildGoogleMapsUrl, sanitizeExternalUrl } from "../parse";
import type { AnalyzedLocation } from "../types";

const USER_AGENT = "Nox-Instagram-Extension/0.1 (local desktop note app)";
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const GOOGLE_CONSENT_COOKIE =
  "SOCS=CAISHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVuIAEaBgiAo_CmBg";
const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024;

const GOOGLE_MAPS_PHOTO_RE =
  /https?:\/\/(?:lh[3-6]\.googleusercontent\.com\/(?:p|gps-cs-s|gps-proxy|grass-cs)|geo\d\.ggpht\.com\/(?:cbk|p))\/[^"'\s)\\]+/gi;

/** Unescape JSON/JS-encoded Google Maps photo URLs and upgrade tiny thumbnails to 800×600. */
export function normalizeGoogleMapsPhotoUrl(raw: string): string | undefined {
  const unescaped = raw
    .replace(/\\u003d/gi, "=")
    .replace(/\\u0026/gi, "&")
    .trim();
  const safe = sanitizeExternalUrl(unescaped);
  if (!safe) return undefined;
  if (/googleusercontent\.com\//i.test(safe)) {
    const eqIndex = safe.lastIndexOf("=");
    const slashIndex = safe.lastIndexOf("/");
    if (eqIndex > slashIndex) {
      return `${safe.slice(0, eqIndex)}=w800-h600-k-no`;
    }
    return `${safe}=w800-h600-k-no`;
  }
  return safe;
}

/** Extract deduplicated Google Maps place photo URLs from a `tbm=map` response body. */
export function extractGoogleMapsPhotoUrls(responseText: string): string[] {
  const matches = responseText.match(GOOGLE_MAPS_PHOTO_RE) ?? [];
  const seen = new Set<string>();
  const results: string[] = [];
  for (const match of matches) {
    const normalized = normalizeGoogleMapsPhotoUrl(match);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    results.push(normalized);
  }
  return results;
}

async function fetchGoogleMapsPhotosForQuery(
  query: string,
  lat: number | undefined,
  lng: number | undefined,
  signal: AbortSignal,
): Promise<string[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  const pbLat = typeof lat === "number" && Number.isFinite(lat) ? lat : 0;
  const pbLng = typeof lng === "number" && Number.isFinite(lng) ? lng : 0;
  const pb = `!4m12!1m3!1d10000!2d${pbLng}!3d${pbLat}!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!7i20!10b1!12m16!1m1!18b1!2m3!5m1!6e2!20e3!10b1!12b1!13b1!16b1!17m1!3e1!20m3!5e2!6b1!14b1!19m4!2m3!1i360!2i120!4i8!20m57!2m2!1i203!2i100!3m2!2i4!5b1!6m6!1m2!1i86!2i86!1m2!1i408!2i240!7m42!1m3!1e1!2b0!3e3!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e8!2b0!3e3!1m3!1e10!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e9!2b1!3e2!1m3!1e10!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e4!2b1!4b1!9b0!22m1!1e81`;
  const url = `https://www.google.com/search?tbm=map&authuser=0&hl=en&pb=${pb}&q=${encodeURIComponent(cleanQuery)}`;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const resp = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
        Cookie: GOOGLE_CONSENT_COOKIE,
      },
      signal: controller.signal,
    });
    if (!resp.ok) return [];
    const text = await resp.text();
    return extractGoogleMapsPhotoUrls(text);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

async function downloadAndSavePhoto(
  photoUrl: string,
  signal: AbortSignal,
  saveSharedAsset?: (data: Uint8Array, mimeType: string) => Promise<string>,
): Promise<string | undefined> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(photoUrl, {
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "image/jpeg,image/png,image/webp,image/*;q=0.8",
      },
      signal: controller.signal,
    });
    if (!resp.ok) return undefined;
    const rawType = (resp.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!rawType.startsWith("image/")) return undefined;
    const bytes = new Uint8Array(await resp.arrayBuffer());
    if (bytes.byteLength < 1024 || bytes.byteLength > MAX_DOWNLOAD_BYTES) return undefined;
    if (saveSharedAsset) {
      try {
        const assetFilename = await saveSharedAsset(bytes, rawType);
        return `itonox://assets/${assetFilename}`;
      } catch {
        // Fall through to remote URL if saving to shared assets fails.
      }
    }
    return photoUrl;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

/**
 * Fetch a real place photo from Google Maps for the location (falling back to
 * the city on Google Maps if the exact venue has no photo) and persist it into
 * Nox's shared asset library so the preview pin never expires.
 */
async function fetchGoogleMapsPlacePhoto(
  loc: AnalyzedLocation,
  lat: number | undefined,
  lng: number | undefined,
  signal: AbortSignal,
  saveSharedAsset?: (data: Uint8Array, mimeType: string) => Promise<string>,
): Promise<string | undefined> {
  const join = (parts: Array<string | undefined>) =>
    parts
      .map((part) => part?.trim())
      .filter((part): part is string => Boolean(part))
      .join(", ");

  const queries: string[] = [];
  for (const candidate of [
    join([loc.name, loc.address, loc.city, loc.country]),
    join([loc.name, loc.city, loc.country]),
    join([loc.city, loc.country]),
  ]) {
    if (candidate && !queries.includes(candidate)) {
      queries.push(candidate);
    }
  }

  for (const query of queries) {
    if (signal.aborted) return undefined;
    const candidates = await fetchGoogleMapsPhotosForQuery(query, lat, lng, signal);
    for (const candidateUrl of candidates.slice(0, 3)) {
      if (signal.aborted) return undefined;
      const saved = await downloadAndSavePhoto(candidateUrl, signal, saveSharedAsset);
      if (saved) return saved;
    }
  }
  return undefined;
}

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
 * preview image for the location note and map pin:
 * 1. Place photo from Google Maps (falling back to the city on Google Maps),
 *    saved into Nox's shared asset library (`itonox://assets/<sha256>.<ext>`)
 * 2. Fallback if Google Maps returns no photo: verified `imageUrl` from AI/web
 *    search, OSM/website `og:image`, Wikipedia / Wikimedia Commons, or a saved
 *    video screenshot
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

    if (lat === undefined || lng === undefined) {
      const geo = await geocodeLocation(loc, signal);
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
        if (!address && geo.address) address = geo.address;
        osmWebsite = geo.website;
        osmImage = geo.osmImage;
      }
    }

    // Always prefer the Google Maps photo of the place (or its city) for the preview pin.
    let imageUrl = await fetchGoogleMapsPlacePhoto(
      { ...loc, ...(address && { address }) },
      lat,
      lng,
      signal,
      saveSharedAsset,
    );

    if (!imageUrl) {
      imageUrl = sanitizeExternalUrl(loc.imageUrl) ?? osmImage;
    }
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
