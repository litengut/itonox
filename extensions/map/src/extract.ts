import { noteTitle, type Note } from "@itonox/core/notes";
import type { Property, PropertyCatalog, PropertyValue } from "@itonox/core/properties";
import type { MapNoteItem } from "./types";

export interface ParsedCoordinates {
  lat: number;
  lng: number;
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Parse lat/lng coordinates from common formats:
 * - "48.8566, 2.3522" or "48.8566 2.3522"
 * - "48.8566° N, 2.3522° E"
 * - Google Maps / Apple Maps / geo: URLs
 * - { lat, lng } or { latitude, longitude } objects
 */
export function parseCoordinates(value: unknown): ParsedCoordinates | null {
  if (value == null) return null;

  if (typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const rawLat = obj.lat ?? obj.latitude;
    const rawLng = obj.lng ?? obj.lon ?? obj.longitude;
    const lat = typeof rawLat === "number" ? rawLat : Number(rawLat);
    const lng = typeof rawLng === "number" ? rawLng : Number(rawLng);
    if (isValidLatLng(lat, lng)) return { lat, lng };
    if (typeof obj.coordinates === "string") {
      const nested = parseCoordinates(obj.coordinates);
      if (nested) return nested;
    }
    return null;
  }

  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;

  // geo:lat,lng
  const geoMatch = /^geo:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i.exec(text);
  if (geoMatch) {
    const lat = Number(geoMatch[1]);
    const lng = Number(geoMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // Google Maps / Apple Maps URLs with @lat,lng or q=lat,lng or ll=lat,lng
  if (/^https?:\/\//i.test(text)) {
    const atMatch = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(text);
    if (atMatch) {
      const lat = Number(atMatch[1]);
      const lng = Number(atMatch[2]);
      if (isValidLatLng(lat, lng)) return { lat, lng };
    }
    try {
      const url = new URL(text);
      for (const param of ["ll", "q", "query", "center", "sll"]) {
        const val = url.searchParams.get(param);
        if (!val) continue;
        const parsed = parseCoordinates(val);
        if (parsed) return parsed;
      }
    } catch {}
    return null;
  }

  // Cardinal direction format: "48.8566° N, 2.3522° E"
  const cardinal =
    /^\(?\s*(\d+(?:\.\d+)?)\s*°?\s*([NS])\s*[,;\s]+\s*(\d+(?:\.\d+)?)\s*°?\s*([EW])\s*\)?$/i.exec(
      text,
    );
  if (cardinal) {
    let lat = Number(cardinal[1]);
    let lng = Number(cardinal[3]);
    if (cardinal[2]!.toUpperCase() === "S") lat = -lat;
    if (cardinal[4]!.toUpperCase() === "W") lng = -lng;
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // Plain decimal pair: "48.8566, 2.3522"
  const plain = /^\(?\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*\)?$/.exec(text);
  if (plain) {
    const lat = Number(plain[1]);
    const lng = Number(plain[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  return null;
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

function isImageReference(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^(https?:\/\/|itonox:\/\/|file:\/\/|data:image\/)/i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith("/") && /\.(png|jpe?g|webp|gif|heic|avif|bmp|tiff?)$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function extractPreview(raw: unknown): { previewImage?: string; previewText?: string } {
  if (raw == null) return {};

  if (typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const img =
      asNonEmptyString(obj.image) ??
      asNonEmptyString(obj.imageUrl) ??
      asNonEmptyString(obj.url) ??
      asNonEmptyString(obj.src);
    const txt = asNonEmptyString(obj.text) ?? asNonEmptyString(obj.caption);
    return {
      ...(img && { previewImage: img }),
      ...(txt && { previewText: txt }),
    };
  }

  if (Array.isArray(raw)) {
    let previewImage: string | undefined;
    let previewText: string | undefined;
    for (const entry of raw) {
      const parsed = extractPreview(entry);
      if (!previewImage && parsed.previewImage) previewImage = parsed.previewImage;
      if (!previewText && parsed.previewText) previewText = parsed.previewText;
    }
    return {
      ...(previewImage && { previewImage }),
      ...(previewText && { previewText }),
    };
  }

  const text = asNonEmptyString(raw);
  if (!text) return {};

  // Markdown image syntax: ![alt](url)
  const mdImage = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(text);
  if (mdImage) {
    const alt = mdImage[1]?.trim() || undefined;
    const url = mdImage[2]?.trim() || undefined;
    return {
      ...(url && { previewImage: url }),
      ...(alt && { previewText: alt }),
    };
  }

  if (isImageReference(text)) {
    return { previewImage: text };
  }

  return { previewText: text };
}

function findCatalogProperties(
  catalog: PropertyCatalog,
  matcher: (prop: Property) => boolean,
): Property[] {
  return catalog
    .all()
    .map((entry) => entry.property)
    .filter(matcher);
}

function readFirstValue(
  note: Note,
  catalog: PropertyCatalog,
  props: readonly Property[],
  rawKeys: readonly string[],
): PropertyValue | undefined {
  for (const property of props) {
    const val = catalog.read(note, property.id);
    if (val !== undefined && val !== null && val !== "") return val;
  }
  for (const key of rawKeys) {
    const val = note.properties[key];
    if (val !== undefined && val !== null && val !== "") return val;
  }
  return undefined;
}

/**
 * Extracts all notes that have a `location` property (or Instagram location
 * metadata) into items ready for the native Apple Maps view, including their
 * `preview` property if present.
 */
export function extractMapNotes(
  notes: readonly Note[],
  catalog: PropertyCatalog,
): MapNoteItem[] {
  const locationProps = findCatalogProperties(
    catalog,
    (p) =>
      p.key.toLowerCase() === "location" ||
      p.name.toLowerCase() === "location" ||
      p.id.toLowerCase() === "location",
  );
  const coordProps = findCatalogProperties(
    catalog,
    (p) =>
      p.key.toLowerCase() === "coordinates" ||
      p.name.toLowerCase() === "coordinates",
  );
  const previewProps = findCatalogProperties(
    catalog,
    (p) =>
      p.key.toLowerCase() === "preview" ||
      p.name.toLowerCase() === "preview" ||
      p.id.toLowerCase() === "preview",
  );

  const items: MapNoteItem[] = [];

  for (const note of notes) {
    const rawLocation = readFirstValue(note, catalog, locationProps, ["location"]);
    const rawCoords = readFirstValue(note, catalog, coordProps, ["coordinates"]);
    const igMeta = note.properties["instagram:location-meta"] as
      | Record<string, unknown>
      | undefined;

    if (rawLocation === undefined && rawCoords === undefined && !igMeta) {
      continue;
    }

    const coords =
      parseCoordinates(rawLocation) ??
      parseCoordinates(rawCoords) ??
      parseCoordinates(igMeta);

    let locationText: string | undefined;
    if (typeof rawLocation === "string") {
      locationText = rawLocation.trim() || undefined;
    } else if (rawLocation && typeof rawLocation === "object" && !Array.isArray(rawLocation)) {
      const obj = rawLocation as Record<string, unknown>;
      locationText =
        asNonEmptyString(obj.name) ??
        asNonEmptyString(obj.address) ??
        asNonEmptyString(obj.label);
    }

    if (!locationText && igMeta && typeof igMeta === "object") {
      const parts = [
        asNonEmptyString(igMeta.address),
        asNonEmptyString(igMeta.city),
        asNonEmptyString(igMeta.country),
      ].filter(Boolean);
      locationText = parts.join(", ") || asNonEmptyString(igMeta.name);
    }

    if (!coords && !locationText) {
      continue;
    }

    const rawPreview = readFirstValue(note, catalog, previewProps, ["preview"]);
    const preview = extractPreview(rawPreview);
    if (!preview.previewImage && igMeta && typeof igMeta === "object") {
      const igImg = asNonEmptyString(igMeta.imageUrl);
      if (igImg) preview.previewImage = igImg;
    }

    items.push({
      id: note.id,
      title: noteTitle(note),
      ...(locationText && { locationText }),
      ...(coords && { lat: coords.lat, lng: coords.lng }),
      ...(preview.previewImage && { previewImage: preview.previewImage }),
      ...(preview.previewText && { previewText: preview.previewText }),
    });
  }

  return items;
}
