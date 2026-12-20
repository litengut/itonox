import { isRecord } from "@itonox/core/guards";
import { z } from "zod";
import type {
  AnalyzedLocation,
  AnalyzedProduct,
  InstagramAnalysis,
  InstagramCategory,
  InstagramLocationMeta,
  InstagramNativeLocation,
  InstagramSavedPost,
  LocationType,
} from "./types";

const shortcodePattern =
  /^https?:\/\/(?:www\.)?instagram\.com\/(?:(reels?|p|tv)\/([A-Za-z0-9_-]+)|[^/]+\/(reels?|p)\/([A-Za-z0-9_-]+))/i;

/** Normalize `/reels/X/`, `/reel/X/`, `/p/X/`, `/user/reel/X/` to a canonical URL + shortcode. */
export function normalizeInstagramUrl(
  raw: string,
): { url: string; shortcode: string; kind: "reel" | "p" } | null {
  const match = shortcodePattern.exec(raw.trim());
  if (!match) return null;
  const rawKind = (match[1] ?? match[3] ?? "p").toLowerCase();
  const shortcode = match[2] ?? match[4];
  if (!shortcode) return null;
  const kind: "reel" | "p" = rawKind.startsWith("reel") ? "reel" : "p";
  return {
    shortcode,
    kind,
    url: `https://www.instagram.com/${kind}/${shortcode}/`,
  };
}

/** Convert an Instagram base64-like shortcode into its numeric media ID string. */
export function shortcodeToMediaId(shortcode: string): string | null {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let id = 0n;
  for (const ch of shortcode) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) return null;
    id = id * 64n + BigInt(idx);
  }
  return id.toString();
}

export function sanitizeExternalUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return undefined;
  try {
    return new URL(trimmed).href;
  } catch {
    return undefined;
  }
}

export function buildGoogleMapsUrl(loc: {
  name: string;
  address?: string;
  city?: string;
  country?: string;
  lat?: number;
  lng?: number;
}): string {
  const queryParts = [loc.name, loc.address, loc.city, loc.country]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));
  if (queryParts.length) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      queryParts.join(", "),
    )}`;
  }
  if (typeof loc.lat === "number" && typeof loc.lng === "number") {
    return `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`;
  }
  return "https://www.google.com/maps/";
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function extractImageUrl(item: Record<string, unknown>): string | undefined {
  const versions = isRecord(item.image_versions2) ? item.image_versions2 : undefined;
  const candidates = Array.isArray(versions?.candidates) ? versions.candidates : [];
  for (const cand of candidates) {
    if (isRecord(cand) && typeof cand.url === "string" && cand.url) {
      return cand.url;
    }
  }
  if (typeof item.display_url === "string" && item.display_url) return item.display_url;
  return undefined;
}

function extractVideoUrl(item: Record<string, unknown>): string | undefined {
  const versions = Array.isArray(item.video_versions) ? item.video_versions : [];
  for (const ver of versions) {
    if (isRecord(ver) && typeof ver.url === "string" && ver.url) {
      return ver.url;
    }
  }
  if (typeof item.video_url === "string" && item.video_url) return item.video_url;
  return undefined;
}

function extractLocation(raw: unknown): InstagramNativeLocation | undefined {
  if (!isRecord(raw)) return undefined;
  const name = readString(raw.name);
  if (!name) return undefined;
  return {
    name,
    ...(readString(raw.address) && { address: readString(raw.address) }),
    ...(readString(raw.city) && { city: readString(raw.city) }),
    ...(readNumber(raw.lat) !== undefined && { lat: readNumber(raw.lat) }),
    ...(readNumber(raw.lng) !== undefined && { lng: readNumber(raw.lng) }),
  };
}

/** Parse one item from Instagram's `/api/v1/feed/saved/posts/` or media info API. */
export function parseInstagramApiItem(
  raw: unknown,
  collection?: string,
): InstagramSavedPost | null {
  if (!isRecord(raw)) return null;
  const media = isRecord(raw.media) ? raw.media : raw;
  const shortcode = readString(media.code) || readString(media.shortcode);
  if (!shortcode) return null;

  const mediaId =
    readString(media.pk) ||
    (typeof media.pk === "number" ? String(media.pk) : "") ||
    readString(media.id) ||
    shortcodeToMediaId(shortcode) ||
    shortcode;

  const productType = readString(media.product_type).toLowerCase();
  const isClips = productType === "clips" || media.is_video === true || Boolean(extractVideoUrl(media));
  const kind: "reel" | "p" = productType === "clips" ? "reel" : "p";

  const carouselRaw = Array.isArray(media.carousel_media) ? media.carousel_media : [];
  const imageUrls: string[] = [];
  let videoUrl = extractVideoUrl(media);

  if (carouselRaw.length) {
    for (const slide of carouselRaw) {
      if (!isRecord(slide)) continue;
      const img = extractImageUrl(slide);
      if (img) imageUrls.push(img);
      if (!videoUrl) videoUrl = extractVideoUrl(slide);
    }
  }
  if (!imageUrls.length) {
    const cover = extractImageUrl(media);
    if (cover) imageUrls.push(cover);
  }

  const captionObj = isRecord(media.caption) ? media.caption : undefined;
  const caption =
    readString(captionObj?.text) ||
    readString(media.caption) ||
    "";

  const user = isRecord(media.user)
    ? media.user
    : isRecord(media.owner)
      ? media.owner
      : undefined;
  const author = readString(user?.username) || "unknown";
  const authorName = readString(user?.full_name) || undefined;

  const takenAtSec = readNumber(media.taken_at) ?? readNumber(media.taken_at_timestamp);
  const mediaType: InstagramSavedPost["mediaType"] = carouselRaw.length
    ? "carousel"
    : videoUrl || isClips
      ? "video"
      : "image";

  return {
    mediaId,
    shortcode,
    url: `https://www.instagram.com/${kind}/${shortcode}/`,
    kind,
    mediaType,
    caption,
    author,
    ...(authorName && { authorName }),
    ...(takenAtSec && { takenAt: takenAtSec * 1000 }),
    ...(collection && { collection }),
    ...(videoUrl && { videoUrl }),
    imageUrls,
    nativeLocation: extractLocation(media.location),
  };
}

/** Parse Instagram's official "Download Your Information" `saved_posts.json`. */
export function parseInstagramExportJson(raw: unknown): Array<{
  url: string;
  shortcode: string;
  kind: "reel" | "p";
  author?: string;
  savedAt?: number;
}> {
  if (!isRecord(raw)) return [];
  const list = Array.isArray(raw.saved_saved_media)
    ? raw.saved_saved_media
    : Array.isArray(raw.saved_posts)
      ? raw.saved_posts
      : [];
  const results: Array<{
    url: string;
    shortcode: string;
    kind: "reel" | "p";
    author?: string;
    savedAt?: number;
  }> = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const author = readString(entry.title) || undefined;
    const map = isRecord(entry.string_map_data) ? entry.string_map_data : undefined;
    const savedOn = map && isRecord(map["Saved on"]) ? map["Saved on"] : undefined;
    const href = readString(savedOn?.href) || readString(entry.href) || readString(entry.url);
    const parsed = normalizeInstagramUrl(href);
    if (!parsed || seen.has(parsed.shortcode)) continue;
    seen.add(parsed.shortcode);
    const ts = readNumber(savedOn?.timestamp);
    results.push({
      ...parsed,
      ...(author && { author }),
      ...(ts && { savedAt: ts * 1000 }),
    });
  }
  return results;
}

const categoryValues = [
  "place",
  "product",
  "recipe",
  "tutorial",
  "inspiration",
  "event",
  "other",
] as const satisfies readonly InstagramCategory[];

const optStr = z
  .unknown()
  .optional()
  .transform((v) => (typeof v === "string" ? v.trim() || undefined : undefined));

const optNum = z
  .unknown()
  .optional()
  .transform((v) => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim()) {
      const n = Number(v.trim());
      if (Number.isFinite(n)) return n;
    }
    return undefined;
  });

export const locationTypeValues = [
  "restaurant",
  "cafe",
  "bar",
  "activity",
  "landmark",
  "nature",
  "shop",
  "hotel",
  "other",
] as const satisfies readonly LocationType[];

const validLocationTypes = new Set<string>(locationTypeValues);

const LOCATION_TYPE_KEYWORDS: ReadonlyArray<[LocationType, RegExp]> = [
  [
    "cafe",
    /\b(caf[eé]|coffee|espresso|roaster|matcha|tea\s*house|bakery|patisserie|pâtisserie|gelato|ice\s*cream|dessert|pastry|boulangerie|brunch)\b/i,
  ],
  [
    "bar",
    /\b(bar|pub|cocktail|speakeasy|brewery|taproom|winery|wine\s*bar|izakaya|nightclub|club|lounge|tavern)\b/i,
  ],
  [
    "restaurant",
    /\b(restaurant|bistro|trattoria|osteria|pizzeria|ramen|sushi|steakhouse|diner|eatery|grill|kitchen|taqueria|noodle|bbq|barbecue|seafood|omakase|dining|food\s*hall|street\s*food|deli|burger|taco)\b/i,
  ],
  [
    "hotel",
    /\b(hotel|resort|hostel|ryokan|motel|villa|airbnb|lodge|inn\b|guesthouse|bed\s*&\s*breakfast|accommodation|stay)\b/i,
  ],
  [
    "shop",
    /\b(shop|store|boutique|market|mall|bookstore|bookshop|thrift|vintage|concept\s*store|souvenir|department\s*store|flea\s*market|gallery\s*shop)\b/i,
  ],
  [
    "nature",
    /\b(park|beach|mountain|lake|waterfall|forest|trail|hike|hiking|canyon|valley|island|garden|botanical|national\s*park|river|cliff|cave|coast|glacier|volcano)\b/i,
  ],
  [
    "landmark",
    /\b(landmark|monument|temple|shrine|cathedral|church|basilica|mosque|castle|palace|tower|bridge|fortress|ruins|historic|memorial|square|plaza|viewpoint|lookout|observatory|statue)\b/i,
  ],
  [
    "activity",
    /\b(activity|experience|tour|museum|gallery|theme\s*park|amusement|aquarium|zoo|spa|onsen|sauna|bathhouse|surf|kayak|dive|diving|ski|climb|climbing|golf|workshop|class|concert|theater|theatre|cinema|festival|arcade|bowling|escape\s*room|adventure|excursion)\b/i,
  ],
];

/** Normalize an explicit location type string (including common synonyms) to a canonical `LocationType`. */
export function normalizeLocationType(raw: unknown): LocationType | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return undefined;
  if (validLocationTypes.has(cleaned)) return cleaned as LocationType;

  for (const [type, pattern] of LOCATION_TYPE_KEYWORDS) {
    if (pattern.test(cleaned)) return type;
  }
  return undefined;
}

/** Infer a `LocationType` from a location's name, description, notes, tags, or markdown text. */
export function inferLocationType(input: {
  name?: string;
  description?: string;
  reelNotes?: string;
  notes?: string;
  tags?: readonly string[];
  text?: string;
}): LocationType {
  // Check tags first since they are often explicit (e.g. #restaurant, #activity).
  if (input.tags?.length) {
    for (const tag of input.tags) {
      const normalized = normalizeLocationType(tag.replace(/^#/, "").split("/").pop());
      if (normalized && normalized !== "other") return normalized;
    }
  }

  const combined = [
    input.name,
    input.description,
    input.reelNotes,
    input.notes,
    input.text,
  ]
    .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    .join(" ");

  if (combined) {
    for (const [type, pattern] of LOCATION_TYPE_KEYWORDS) {
      if (pattern.test(combined)) return type;
    }
  }

  return "other";
}

const locationItemSchema = z.union([
  z.string().transform((name) => ({
    name: name.trim(),
    type: undefined as string | undefined,
    city: undefined,
    country: undefined,
    address: undefined,
    lat: undefined,
    lng: undefined,
    mapsUrl: undefined,
    description: undefined,
    reelNotes: undefined,
    imageUrl: undefined,
    notes: undefined,
  })),
  z
    .object({
      name: optStr,
      title: optStr,
      type: optStr,
      locationType: optStr,
      placeType: optStr,
      category: optStr,
      city: optStr,
      country: optStr,
      address: optStr,
      lat: optNum,
      latitude: optNum,
      lng: optNum,
      lon: optNum,
      longitude: optNum,
      mapsUrl: optStr,
      googleMapsUrl: optStr,
      description: optStr,
      reelNotes: optStr,
      imageUrl: optStr,
      notes: optStr,
    })
    .transform((loc) => ({
      name: loc.name ?? loc.title ?? "",
      type: loc.type ?? loc.locationType ?? loc.placeType ?? loc.category,
      city: loc.city,
      country: loc.country,
      address: loc.address,
      lat: loc.lat ?? loc.latitude,
      lng: loc.lng ?? loc.lon ?? loc.longitude,
      mapsUrl: loc.mapsUrl ?? loc.googleMapsUrl,
      description: loc.description,
      reelNotes: loc.reelNotes,
      imageUrl: loc.imageUrl,
      notes: loc.notes,
    })),
]);

const productLinkSchema = z.object({
  label: optStr,
  title: optStr,
  url: optStr,
});

const productItemSchema = z.union([
  z.string().transform((name) => ({
    name: name.trim(),
    brand: undefined,
    category: undefined,
    price: undefined,
    description: undefined,
    searchQuery: undefined,
    links: [] as Array<{ label: string; url: string }>,
  })),
  z
    .object({
      name: optStr,
      brand: optStr,
      category: optStr,
      price: optStr,
      description: optStr,
      searchQuery: optStr,
      links: z
        .unknown()
        .optional()
        .transform((raw) => {
          if (!Array.isArray(raw)) return [];
          const out: Array<{ label: string; url: string }> = [];
          for (const item of raw) {
            const parsed = productLinkSchema.safeParse(item);
            if (parsed.success && parsed.data.url) {
              out.push({
                label: parsed.data.label ?? parsed.data.title ?? "Link",
                url: parsed.data.url,
              });
            }
          }
          return out;
        }),
    })
    .transform((prod) => ({
      name: prod.name ?? "",
      brand: prod.brand,
      category: prod.category,
      price: prod.price,
      description: prod.description,
      searchQuery: prod.searchQuery,
      links: prod.links,
    })),
]);

const analysisSchema = z.object({
  title: optStr,
  summary: optStr,
  category: z.enum(categoryValues).catch("other"),
  keyPoints: z
    .unknown()
    .optional()
    .transform((v) =>
      Array.isArray(v)
        ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        : [],
    ),
  locations: z.unknown().optional(),
  location: z.unknown().optional(),
  products: z.unknown().optional(),
  tags: z
    .unknown()
    .optional()
    .transform((v) =>
      Array.isArray(v)
        ? v.filter((x): x is string => typeof x === "string")
        : [],
    ),
  needsWebSearch: z
    .unknown()
    .optional()
    .transform((v) => (typeof v === "boolean" ? v : undefined)),
});

/** Extract the outermost JSON object from a model reply and validate/normalize it. */
export function parseAnalysisJson(
  rawText: string,
  post: InstagramSavedPost,
): InstagramAnalysis {
  const start = rawText.indexOf("{");
  const end = rawText.lastIndexOf("}");
  let parsedRaw: unknown = {};
  if (start !== -1 && end > start) {
    try {
      parsedRaw = JSON.parse(rawText.slice(start, end + 1));
    } catch {
      parsedRaw = {};
    }
  }
  const data = analysisSchema.parse(parsedRaw);

  const rawLocations = Array.isArray(data.locations)
    ? data.locations
    : data.location
      ? [data.location]
      : [];

  const locations: AnalyzedLocation[] = [];
  for (const entry of rawLocations) {
    const parsedLoc = locationItemSchema.safeParse(entry);
    if (!parsedLoc.success || !parsedLoc.data.name) continue;
    const loc = parsedLoc.data;
    const safeMaps = sanitizeExternalUrl(loc.mapsUrl);
    const isGoogleMaps =
      safeMaps && /google\.[^/]+\/maps|maps\.app\.goo\.gl/i.test(safeMaps);
    const locType =
      normalizeLocationType(loc.type) ??
      inferLocationType({
        name: loc.name,
        description: loc.description,
        reelNotes: loc.reelNotes,
        notes: loc.notes,
      });
    locations.push({
      name: loc.name.trim(),
      type: locType,
      ...(loc.city && { city: loc.city }),
      ...(loc.country && { country: loc.country }),
      ...(loc.address && { address: loc.address }),
      ...(loc.lat !== undefined && { lat: loc.lat }),
      ...(loc.lng !== undefined && { lng: loc.lng }),
      mapsUrl: isGoogleMaps ? safeMaps : buildGoogleMapsUrl(loc),
      ...(loc.description && { description: loc.description }),
      ...(loc.reelNotes && { reelNotes: loc.reelNotes }),
      ...(sanitizeExternalUrl(loc.imageUrl) && {
        imageUrl: sanitizeExternalUrl(loc.imageUrl),
      }),
      ...(loc.notes && { notes: loc.notes }),
    });
  }

  // Always preserve Instagram's own tagged location if the model missed it.
  if (!locations.length && post.nativeLocation) {
    locations.push({
      name: post.nativeLocation.name,
      ...(post.nativeLocation.city && { city: post.nativeLocation.city }),
      ...(post.nativeLocation.address && { address: post.nativeLocation.address }),
      ...(post.nativeLocation.lat !== undefined && { lat: post.nativeLocation.lat }),
      ...(post.nativeLocation.lng !== undefined && { lng: post.nativeLocation.lng }),
      mapsUrl: buildGoogleMapsUrl(post.nativeLocation),
    });
  }

  const rawProducts = Array.isArray(data.products) ? data.products : [];
  const products: AnalyzedProduct[] = [];
  for (const entry of rawProducts) {
    const parsedProd = productItemSchema.safeParse(entry);
    if (!parsedProd.success || !parsedProd.data.name) continue;
    const prod = parsedProd.data;
    products.push({
      name: prod.name.trim(),
      ...(prod.brand && { brand: prod.brand }),
      ...(prod.category && { category: prod.category }),
      ...(prod.price && { price: prod.price }),
      ...(prod.description && { description: prod.description }),
      ...(prod.searchQuery && { searchQuery: prod.searchQuery }),
      links: prod.links
        .map((link) => {
          const safe = sanitizeExternalUrl(link.url);
          return safe ? { label: link.label.trim() || "Link", url: safe } : null;
        })
        .filter((link): link is { label: string; url: string } => Boolean(link)),
    });
  }

  const tags = [
    ...new Set(
      data.tags
        .map((tag) => tag.trim().replace(/^#+/, "").toLowerCase())
        .filter((tag) => tag.length > 0 && tag.length <= 40 && !tag.includes(":")),
    ),
  ].slice(0, 6);

  const fallbackTitle =
    post.caption.split(/\r?\n/)[0]?.trim().slice(0, 60) ||
    `Instagram save by @${post.author}`;

  return {
    title: data.title || fallbackTitle,
    summary: data.summary || post.caption.trim().slice(0, 300),
    category: data.category,
    keyPoints: data.keyPoints.map((pt) => pt.trim()).filter(Boolean),
    locations,
    products,
    tags,
    needsWebSearch: data.needsWebSearch,
  };
}

/** Merge default `instagram` + collection + AI tags into a clean tag list. */
export function buildNoteTags(
  post: InstagramSavedPost,
  analysis: InstagramAnalysis,
): string[] {
  const tags = new Set<string>(["instagram"]);
  if (post.collection) {
    const slug = post.collection
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (slug) tags.add(`instagram/${slug}`);
  }
  if (analysis.category && analysis.category !== "other") {
    tags.add(analysis.category);
  }
  for (const tag of analysis.tags) {
    if (tag) tags.add(tag);
  }
  return [...tags].slice(0, 8);
}

/** Build the Markdown note body with the inline Instagram embed, locations, products, and transcript. */
export function buildInstagramNoteMarkdown(
  post: InstagramSavedPost,
  analysis: InstagramAnalysis,
  transcript: string,
): string {
  const lines: string[] = [];

  lines.push("```instagram");
  lines.push(`url: ${post.url}`);
  lines.push(`author: @${post.author}`);
  lines.push("```");
  lines.push("");

  const metaParts = [
    `Saved from **[@${post.author}](${post.url})**`,
    ...(post.collection ? [`Collection: *${post.collection}*`] : []),
  ];
  lines.push(`> ${metaParts.join(" · ")}`);
  lines.push("");

  if (analysis.summary) {
    lines.push("## Summary");
    lines.push(analysis.summary);
    lines.push("");
  }

  if (analysis.keyPoints.length) {
    lines.push("## Key Takeaways");
    for (const point of analysis.keyPoints) {
      lines.push(`- ${point}`);
    }
    lines.push("");
  }

  if (analysis.locations.length) {
    lines.push("## Locations");
    for (const loc of analysis.locations) {
      const place = [loc.city, loc.country].filter(Boolean).join(", ");
      const wikiName = loc.name.replace(/[\[\]|]/g, "").trim();
      const heading = place ? `[[${wikiName}]] — ${place}` : `[[${wikiName}]]`;
      const coords = formatCoordinates(loc.lat, loc.lng);
      lines.push(`- ${heading}  `);
      lines.push(
        `  [Open in Google Maps](${loc.mapsUrl})${coords ? ` · \`${coords}\`` : ""}`,
      );
      const details = [loc.address, loc.reelNotes || loc.notes]
        .filter(Boolean)
        .join(" · ");
      if (details) lines.push(`  *${details}*`);
    }
    lines.push("");
  }

  if (analysis.products.length) {
    lines.push("## Products");
    for (const prod of analysis.products) {
      const brand = prod.brand ? ` (${prod.brand})` : "";
      const price = prod.price ? ` — ${prod.price}` : "";
      lines.push(`- **${prod.name}**${brand}${price}`);
      if (prod.description) {
        lines.push(`  ${prod.description}`);
      }
      if (prod.links.length) {
        const linkText = prod.links
          .map((link) => `[${link.label}](${link.url})`)
          .join(" · ");
        lines.push(`  ${linkText}`);
      } else {
        const query = encodeURIComponent(
          prod.searchQuery || [prod.brand, prod.name].filter(Boolean).join(" "),
        );
        lines.push(`  [Search product](https://www.google.com/search?q=${query})`);
      }
    }
    lines.push("");
  }

  const caption = post.caption.trim();
  const cleanTranscript = transcript.trim();
  const topComments = (post.topComments ?? []).slice(0, 10);
  if (caption || cleanTranscript || topComments.length) {
    lines.push("---");
    if (caption) {
      lines.push("### Original Caption");
      lines.push(caption);
      lines.push("");
    }
    if (cleanTranscript) {
      lines.push("### Audio Transcript");
      lines.push(cleanTranscript);
      lines.push("");
    }
    if (topComments.length) {
      lines.push("### Top Comments");
      for (const comment of topComments) {
        const cleanText = comment.text.replace(/\s+/g, " ").trim();
        const likes =
          comment.likes && comment.likes > 0
            ? ` *(${comment.likes} ${comment.likes === 1 ? "like" : "likes"})*`
            : "";
        lines.push(`- **@${comment.author}**: ${cleanText}${likes}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

/** Format coordinates as `"lat, lng"` with 5 decimal places (~1m precision). */
export function formatCoordinates(
  lat: number | undefined,
  lng: number | undefined,
): string | undefined {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    return undefined;
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function toLocationMeta(loc: AnalyzedLocation): InstagramLocationMeta {
  const coordinates = formatCoordinates(loc.lat, loc.lng);
  const type =
    normalizeLocationType(loc.type) ??
    inferLocationType({
      name: loc.name,
      description: loc.description,
      reelNotes: loc.reelNotes,
      notes: loc.notes,
    });
  return {
    name: loc.name.trim(),
    type,
    ...(coordinates && { coordinates }),
    ...(loc.lat !== undefined && { lat: loc.lat }),
    ...(loc.lng !== undefined && { lng: loc.lng }),
    ...(loc.address && { address: loc.address }),
    ...(loc.city && { city: loc.city }),
    ...(loc.country && { country: loc.country }),
    mapsUrl: loc.mapsUrl || buildGoogleMapsUrl(loc),
    ...(loc.imageUrl && { imageUrl: loc.imageUrl }),
  };
}

export function buildLocationNoteTags(loc: AnalyzedLocation): string[] {
  const tags = new Set<string>(["instagram", "location", "place"]);
  if (loc.country) {
    const slug = loc.country
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (slug) tags.add(`place/${slug}`);
  }
  if (loc.city) {
    const slug = loc.city
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (slug) tags.add(`place/${slug}`);
  }
  return [...tags].slice(0, 7);
}

function buildReelMentionLine(
  loc: AnalyzedLocation,
  reelTitle: string,
  author: string,
): string {
  const safeTitle = reelTitle.replace(/[\[\]|]/g, "").trim();
  const said = (loc.reelNotes || loc.notes || "").trim();
  const handle = author.startsWith("@") ? author : `@${author}`;
  return said
    ? `- [[${safeTitle}]] (${handle}) — ${said}`
    : `- [[${safeTitle}]] (${handle})`;
}

/** Build a dedicated Markdown note for a specific location mentioned in a Reel. */
export function buildLocationNoteMarkdown(
  loc: AnalyzedLocation,
  reelTitle: string,
  author: string,
): string {
  const lines: string[] = [];

  if (loc.imageUrl) {
    lines.push("```image");
    lines.push(`url: ${loc.imageUrl}`);
    lines.push(`caption: ${loc.name}`);
    lines.push("```");
    lines.push("");
  }

  const place = [loc.city, loc.country].filter(Boolean).join(", ");
  const coords = formatCoordinates(loc.lat, loc.lng);
  const infoParts = [
    ...(place ? [`**${place}**`] : []),
    `[Open in Google Maps](${loc.mapsUrl || buildGoogleMapsUrl(loc)})`,
    ...(coords ? [`\`${coords}\``] : []),
  ];
  lines.push(`> ${infoParts.join(" · ")}`);
  if (loc.address) {
    lines.push(`> ${loc.address}`);
  }
  lines.push("");

  const description =
    loc.description?.trim() ||
    (place ? `${loc.name} in ${place}.` : `${loc.name}.`);
  lines.push("## Description");
  lines.push(description);
  lines.push("");

  lines.push("## Mentioned in Reels");
  lines.push(buildReelMentionLine(loc, reelTitle, author));
  lines.push("");

  return lines.join("\n").trimEnd() + "\n";
}

/** Append a new Reel mention to an existing Location note without duplicating it. */
export function appendReelToLocationMarkdown(
  existingMarkdown: string,
  loc: AnalyzedLocation,
  reelTitle: string,
  author: string,
): string {
  const safeTitle = reelTitle.replace(/[\[\]|]/g, "").trim();
  if (existingMarkdown.includes(`[[${safeTitle}]]`)) {
    return existingMarkdown;
  }
  const mention = buildReelMentionLine(loc, reelTitle, author);
  const heading = "## Mentioned in Reels";
  if (existingMarkdown.includes(heading)) {
    return existingMarkdown.trimEnd() + "\n" + mention + "\n";
  }
  return existingMarkdown.trimEnd() + `\n\n${heading}\n${mention}\n`;
}

/** Initial note title derived from the Instagram API payload before AI analysis runs. */
export function initialPostTitle(post: {
  caption?: string;
  author?: string;
  shortcode: string;
}): string {
  const firstLine = (post.caption ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (firstLine) {
    return firstLine.length > 64 ? firstLine.slice(0, 61).trimEnd() + "…" : firstLine;
  }
  return post.author && post.author !== "unknown"
    ? `Instagram save by @${post.author}`
    : `Instagram save ${post.shortcode}`;
}

/** Initial Markdown note body populated immediately from Instagram API fields while queued for AI. */
export function buildInitialInstagramNoteMarkdown(post: {
  url: string;
  author: string;
  collection?: string;
  caption?: string;
  nativeLocation?: InstagramNativeLocation;
}): string {
  const lines: string[] = [];

  lines.push("```instagram");
  lines.push(`url: ${post.url}`);
  lines.push(`author: @${post.author}`);
  lines.push("```");
  lines.push("");

  const metaParts = [
    `Saved from **[@${post.author}](${post.url})**`,
    ...(post.collection ? [`Collection: *${post.collection}*`] : []),
  ];
  lines.push(`> ${metaParts.join(" · ")}`);
  lines.push("");
  lines.push("*Queued for AI analysis…*");
  lines.push("");

  if (post.nativeLocation) {
    const loc = post.nativeLocation;
    const place = [loc.city].filter(Boolean).join(", ");
    const coords = formatCoordinates(loc.lat, loc.lng);
    lines.push("## Locations");
    lines.push(`- **${loc.name}**${place ? ` — ${place}` : ""}  `);
    lines.push(
      `  [Open in Google Maps](${buildGoogleMapsUrl(loc)})${coords ? ` · \`${coords}\`` : ""}`,
    );
    if (loc.address) lines.push(`  *${loc.address}*`);
    lines.push("");
  }

  const caption = post.caption?.trim();
  if (caption) {
    lines.push("---");
    lines.push("### Original Caption");
    lines.push(caption);
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}
