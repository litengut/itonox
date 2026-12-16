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

/** Geocode a location via free OpenStreetMap Nominatim when lat/lng are missing. */
async function geocodeLocation(
  loc: AnalyzedLocation,
  signal: AbortSignal,
): Promise<{ lat: number; lng: number; address?: string } | null> {
  const query = [loc.name, loc.address, loc.city, loc.country]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(", ");
  if (!query) return null;
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
  const data = await fetchJsonWithTimeout(url, signal);
  if (!Array.isArray(data) || !data.length || !isRecord(data[0])) return null;
  const lat = Number(data[0].lat);
  const lng = Number(data[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const address =
    typeof data[0].display_name === "string" ? data[0].display_name : undefined;
  return { lat, lng, address };
}

/** Try Wikipedia REST summary for a real landmark/place preview thumbnail. */
async function fetchWikipediaPreviewImage(
  loc: AnalyzedLocation,
  signal: AbortSignal,
): Promise<string | undefined> {
  const candidates = [
    loc.name,
    loc.city ? `${loc.name} ${loc.city}` : "",
  ].filter(Boolean);
  for (const title of candidates) {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      title.replace(/\s+/g, "_"),
    )}`;
    const data = await fetchJsonWithTimeout(url, signal, 4000);
    if (!isRecord(data)) continue;
    const thumb = isRecord(data.thumbnail) ? data.thumbnail : undefined;
    const original = isRecord(data.originalimage) ? data.originalimage : undefined;
    const src = sanitizeExternalUrl(
      typeof thumb?.source === "string"
        ? thumb.source
        : typeof original?.source === "string"
          ? original.source
          : undefined,
    );
    if (src) return src;
  }
  return undefined;
}

/** Build an OpenStreetMap static map preview URL centered on coordinates. */
function staticMapPreviewUrl(lat: number, lng: number): string {
  return `https://staticmap.openstreetmap.de/staticmap.php?center=${lat.toFixed(5)},${lng.toFixed(5)}&zoom=15&size=640x320&markers=${lat.toFixed(5)},${lng.toFixed(5)},red-pushpin`;
}

/**
 * Enrich extracted locations with coordinates (Nominatim fallback) and a
 * preview image (AI imageUrl → Wikipedia photo → static map preview → cover image).
 */
export async function enrichLocations(
  locations: AnalyzedLocation[],
  fallbackCoverImageUrl: string | undefined,
  signal: AbortSignal,
): Promise<AnalyzedLocation[]> {
  const enriched: AnalyzedLocation[] = [];
  for (const loc of locations) {
    if (signal.aborted) {
      enriched.push(loc);
      continue;
    }
    let lat = loc.lat;
    let lng = loc.lng;
    let address = loc.address;

    if (lat === undefined || lng === undefined) {
      const geo = await geocodeLocation(loc, signal);
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
        if (!address && geo.address) address = geo.address;
      }
    }

    let imageUrl = sanitizeExternalUrl(loc.imageUrl);
    if (!imageUrl) {
      imageUrl = await fetchWikipediaPreviewImage(loc, signal);
    }
    if (!imageUrl && lat !== undefined && lng !== undefined) {
      imageUrl = staticMapPreviewUrl(lat, lng);
    }
    if (!imageUrl && fallbackCoverImageUrl) {
      imageUrl = sanitizeExternalUrl(fallbackCoverImageUrl);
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
