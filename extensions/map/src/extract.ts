import { noteTitle, type Note } from "@itonox/core/notes";
import {
  optionsOf,
  type Property,
  type PropertyCatalog,
  type PropertyValue,
} from "@itonox/core/properties";
import { defaultTagColor, shownLook, type TagColor } from "@itonox/property-types/look";
import { readTags } from "@itonox/query/tags";
import { resolveTagColorHex } from "./colors";
import type { MapNoteItem, MapRingLabel } from "./types";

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

export interface MapRingPropertyOption {
  id: string;
  name: string;
}

export interface MapRingValueOption extends MapRingLabel {
  count: number;
}

export interface ExtractMapNotesOptions {
  /**
   * Property id (e.g. `"tags"`, or any catalog property id) whose values
   * control the colored ring(s) around each map preview circle.
   * Pass `null` or `""` for no property-driven rings (plain white ring).
   * Defaults to `"tags"`.
   */
  ringPropertyId?: string | null;
  /**
   * Optional allowlist of values (e.g. `["restaurant", "activity"]`) for the
   * ring property. When non-empty, only matching values (or sub-tags like
   * `restaurant/ramen`) appear on the outer ring; other values are ignored.
   */
  ringValues?: readonly string[] | null;
  /** Optional custom resolver from Tailwind `TagColor` to `#rrggbb` hex. */
  resolveColor?: (color: TagColor) => string;
}

const EXCLUDED_RING_KEYS = new Set(["location", "coordinates", "preview"]);

/**
 * Lists properties suitable for controlling the preview rings on the map,
 * placing `tags` first, followed by choice/checkbox properties, then other
 * visible properties.
 */
export function listRingProperties(catalog: PropertyCatalog): MapRingPropertyOption[] {
  const entries = catalog
    .all()
    .map((entry) => entry.property)
    .filter(
      (prop) =>
        prop.access !== "hidden" &&
        !EXCLUDED_RING_KEYS.has(prop.key.toLowerCase()) &&
        !EXCLUDED_RING_KEYS.has(prop.id.toLowerCase()),
    );

  const rank = (prop: Property): number => {
    if (prop.id === "tags" || prop.key === "tags") return 0;
    if (prop.type.id === "multi-select" || prop.type.id === "select") return 1;
    if (prop.type.id === "checkbox") return 2;
    return 3;
  };

  entries.sort((a, b) => {
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });

  return entries.map((prop) => ({ id: prop.id, name: prop.name }));
}

function matchesRingAllowlist(
  label: string,
  allowlist: readonly string[] | null | undefined,
): boolean {
  if (!allowlist || allowlist.length === 0) return true;
  const lower = label.toLowerCase();
  return allowlist.some((allowed) => {
    const target = allowed.toLowerCase();
    return lower === target || lower.startsWith(`${target}/`);
  });
}

function extractRingLabels(
  note: Note,
  catalog: PropertyCatalog,
  ringPropertyId: string,
  resolveColor: (color: TagColor) => string,
  allowlist?: readonly string[] | null,
): MapRingLabel[] {
  const prop = catalog.get(ringPropertyId)?.property;
  const isTags =
    ringPropertyId === "tags" || prop?.id === "tags" || prop?.key === "tags";

  const rawValue = prop
    ? catalog.read(note, prop.id) ??
      note.properties[prop.id] ??
      note.properties[prop.key]
    : isTags
      ? readTags(note)
      : note.properties[ringPropertyId];

  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return [];
  }

  const options = prop ? optionsOf(prop.type) : [];
  const findOption = (raw: string) => {
    const lower = raw.toLowerCase();
    return options.find(
      (opt) => opt.id === raw || opt.name.toLowerCase() === lower,
    );
  };

  const results: MapRingLabel[] = [];
  const seen = new Set<string>();
  const push = (label: string, color: TagColor) => {
    const key = label.toLowerCase();
    if (!label || seen.has(key)) return;
    if (!matchesRingAllowlist(label, allowlist)) return;
    seen.add(key);
    results.push({ label, colorHex: resolveColor(color) });
  };

  if (prop?.type.id === "checkbox" || typeof rawValue === "boolean") {
    if (typeof rawValue === "boolean") {
      push(rawValue ? "Yes" : "No", rawValue ? "emerald-500" : "slate-400");
    }
    return results;
  }

  const values = Array.isArray(rawValue) ? rawValue : [rawValue];
  for (const entry of values) {
    const text = asNonEmptyString(entry);
    if (!text) continue;
    const opt = findOption(text);
    if (opt) {
      push(opt.name, shownLook(opt).color);
    } else if (isTags || prop?.type.id === "select" || prop?.type.id === "multi-select") {
      push(text, shownLook({ name: text }).color);
    } else {
      push(text, defaultTagColor(text));
    }
  }

  return results;
}

/**
 * Lists all distinct values available for a ring property across the given
 * notes (plus any defined options on that property), with their resolved color
 * and note count so the user can pick specific values (e.g. `restaurant`,
 * `activity`) to control the outer ring.
 */
export function listRingPropertyValues(
  notes: readonly Note[],
  catalog: PropertyCatalog,
  ringPropertyId: string | null | undefined,
  resolveColor: (color: TagColor) => string = resolveTagColorHex,
): MapRingValueOption[] {
  if (!ringPropertyId) return [];

  const byKey = new Map<string, MapRingValueOption>();
  const prop = catalog.get(ringPropertyId)?.property;

  // Seed with defined options (if any) so configured choices are always pickable.
  if (prop) {
    for (const opt of optionsOf(prop.type)) {
      const key = opt.name.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, {
          label: opt.name,
          colorHex: resolveColor(shownLook(opt).color),
          count: 0,
        });
      }
    }
  }

  for (const note of notes) {
    const labels = extractRingLabels(note, catalog, ringPropertyId, resolveColor);
    for (const item of labels) {
      const key = item.label.toLowerCase();
      const existing = byKey.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        byKey.set(key, { ...item, count: 1 });
      }
    }
  }

  return [...byKey.values()].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.label.localeCompare(b.label);
  });
}

/**
 * Extracts all notes that have a `location` property (or Instagram location
 * metadata) into items ready for the native Apple Maps view, including their
 * `preview` property and property-controlled ring colors if present.
 */
export function extractMapNotes(
  notes: readonly Note[],
  catalog: PropertyCatalog,
  options: ExtractMapNotesOptions = {},
): MapNoteItem[] {
  const ringPropertyId =
    options.ringPropertyId === undefined ? "tags" : options.ringPropertyId;
  const resolveColor = options.resolveColor ?? resolveTagColorHex;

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

    const ringLabels = ringPropertyId
      ? extractRingLabels(
          note,
          catalog,
          ringPropertyId,
          resolveColor,
          options.ringValues,
        )
      : [];
    const ringColors = ringLabels.map((r) => r.colorHex);
    const accentHex = ringColors[0];

    items.push({
      id: note.id,
      title: noteTitle(note),
      ...(locationText && { locationText }),
      ...(coords && { lat: coords.lat, lng: coords.lng }),
      ...(preview.previewImage && { previewImage: preview.previewImage }),
      ...(preview.previewText && { previewText: preview.previewText }),
      ...(accentHex && { accentHex }),
      ...(ringColors.length > 0 && { ringColors }),
      ...(ringLabels.length > 0 && { ringLabels }),
    });
  }

  return items;
}
