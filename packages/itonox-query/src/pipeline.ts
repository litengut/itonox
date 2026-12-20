import type { ExcalidrawElement } from "@excalidraw/element/types";
import { elementSearchText } from "@itonox/canvas/data";
import { needsIndex } from "@itonox/agent/aiIndex";
import {
  isKind,
  kindLabel,
  noteCreationDate,
  noteDateKey,
  noteModified,
  notePreview,
  noteText,
  noteTitle,
  type Note,
} from "@itonox/core/notes";
import {
  optionsOf,
  type Property,
  type PropertyCatalog,
  type PropertyValue,
  type Scalar,
} from "@itonox/core/properties";
import { indexSearchText, scoreSearchTerm } from "./fuzzySearch";
import { emptyGroupKey } from "./query";
import { mergeSemantic, type RankedNote, type SemanticHit } from "./semantic";
import { lastActivityAt, type SortDirection } from "./sorting";
import { normalizeTag } from "./tagQuery";
import { readTags } from "./tags";
import { lastOpenedSignal, type LastOpened } from "./timeTags";
import type {
  DateBucket,
  GroupDirective,
  ParsedUnifiedQuery,
  SortDirective,
} from "./unifiedQuery";

// ------------------------------------------------------------ lexical search

function indexNote(note: Note) {
  const body = noteText(note);
  return {
    title: indexSearchText(noteTitle(note)),
    body: indexSearchText(body),
    tags: indexSearchText(readTags(note).join("\n")),
    ai: indexSearchText(
      needsIndex(note)
        ? ""
        : [note.properties?.description, note.properties?.terms, note.properties?.summary]
            .filter(Boolean)
            .join("\n"),
    ),
  };
}

const noteIndexes = new WeakMap<Note, ReturnType<typeof indexNote>>();
const elementIndexes = new WeakMap<ExcalidrawElement, ReturnType<typeof indexSearchText>>();

/**
 * Run lexical search over an already-filtered list of eligible notes.
 * Retains the best matching canvas element for direct navigation.
 */
export function lexicalSearchEligible(
  eligibleNotes: readonly Note[],
  terms: readonly string[],
): RankedNote[] {
  if (!terms.length) {
    return eligibleNotes.map((note) => ({ note, score: 0 }));
  }

  const out: RankedNote[] = [];
  for (const note of eligibleNotes) {
    let index = noteIndexes.get(note);
    if (!index) {
      index = indexNote(note);
      noteIndexes.set(note, index);
    }

    let score = 0;
    let matchedAll = true;
    for (const term of terms) {
      const titleScore = scoreSearchTerm(index.title, term);
      const termScore =
        titleScore === 4
          ? 44
          : Math.max(
              titleScore ? titleScore * 10 + 4 : 0,
              scoreSearchTerm(index.tags, term) * 10,
              scoreSearchTerm(index.body, term) * 10,
              scoreSearchTerm(index.ai, term) * 8,
            );
      if (!termScore) {
        matchedAll = false;
        break;
      }
      score += termScore;
    }
    if (!matchedAll) continue;

    let match: ExcalidrawElement | undefined;
    let bestElementScore = 0;
    if (isKind(note, "canvas")) {
      for (const element of note.elements) {
        if (element.isDeleted) continue;
        let elementIndex = elementIndexes.get(element);
        if (!elementIndex) {
          elementIndex = indexSearchText(elementSearchText(element));
          elementIndexes.set(element, elementIndex);
        }
        const elementScore = terms.reduce(
          (sum, term) => sum + scoreSearchTerm(elementIndex, term),
          0,
        );
        if (elementScore > bestElementScore) {
          match = element;
          bestElementScore = elementScore;
        }
      }
    }
    out.push({ note, match, score, source: "lexical" });
  }

  return out;
}

// ------------------------------------------------------------------- sorting

function defaultDirection(directive: SortDirective, catalog: PropertyCatalog): SortDirection {
  if (directive.direction) return directive.direction;
  switch (directive.field) {
    case "title":
      return "asc";
    case "relevance":
    case "modified":
    case "created":
    case "opened":
      return "desc";
    default: {
      const prop = directive.property;
      if (!prop) return "asc";
      if (
        catalog.isTypeOf(prop.type, "number") ||
        catalog.isTypeOf(prop.type, "date") ||
        catalog.isTypeOf(prop.type, "datetime")
      ) {
        return "desc";
      }
      return "asc";
    }
  }
}

function readSortValue(
  entry: RankedNote,
  directive: SortDirective,
  catalog: PropertyCatalog,
  opened: LastOpened,
): number | string | undefined {
  const { note } = entry;
  switch (directive.field) {
    case "relevance":
      return entry.score;
    case "modified":
      return noteModified(note);
    case "created":
      return noteCreationDate(note);
    case "opened": {
      const ts = opened[note.id];
      return ts && ts > 0 ? ts : undefined;
    }
    case "title":
      return noteTitle(note).toLowerCase();
    default: {
      const prop = directive.property;
      if (!prop) return undefined;
      const raw = catalog.read(note, prop.id);
      if (raw === undefined || raw === null || raw === "") return undefined;
      const first = Array.isArray(raw) ? raw[0] : raw;
      if (first === undefined || first === null || first === "") return undefined;
      if (typeof first === "number") return first;
      if (typeof first === "boolean") return first ? 1 : 0;
      if (catalog.isTypeOf(prop.type, "select") || catalog.isTypeOf(prop.type, "multi-select")) {
        const opts = optionsOf(prop.type);
        const idx = opts.findIndex((o) => o.id === first);
        if (idx >= 0) return idx;
        return catalog.toText(prop.type, first).toLowerCase();
      }
      if (catalog.isTypeOf(prop.type, "date") || catalog.isTypeOf(prop.type, "datetime")) {
        const parsed = Date.parse(String(first));
        if (Number.isFinite(parsed)) return parsed;
      }
      return String(first).toLowerCase();
    }
  }
}

function compareValues(a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, {
    sensitivity: "base",
    numeric: true,
  });
}

/**
 * Sort ranked notes according to explicit `sort:` directives, or the default:
 * - text query: relevance (desc)
 * - filter-only query: modified (desc)
 * - empty query: recently opened (falling back to modified)
 *
 * Repeated sort directives break ties in written order. Missing values always
 * sort last regardless of direction.
 */
export function sortRankedNotes(
  items: readonly RankedNote[],
  parsed: ParsedUnifiedQuery,
  catalog: PropertyCatalog,
  opened: LastOpened = lastOpenedSignal(),
): RankedNote[] {
  const directives = parsed.modifiers.sorts;
  const indexed = items.map((entry, index) => ({ entry, index }));

  if (!directives.length) {
    if (parsed.textTerms.length > 0) {
      // Relevance descending, tie-break by modified descending
      return indexed
        .sort(
          (a, b) =>
            b.entry.score - a.entry.score ||
            noteModified(b.entry.note) - noteModified(a.entry.note) ||
            a.index - b.index,
        )
        .map((x) => x.entry);
    }
    if (parsed.hasStructuredFilter) {
      // Filter-only default: modified descending
      return indexed
        .sort(
          (a, b) =>
            noteModified(b.entry.note) - noteModified(a.entry.note) || a.index - b.index,
        )
        .map((x) => x.entry);
    }
    // Empty query default: recently opened (lastActivityAt) descending
    return indexed
      .sort(
        (a, b) =>
          lastActivityAt(b.entry.note, opened) - lastActivityAt(a.entry.note, opened) ||
          a.index - b.index,
      )
      .map((x) => x.entry);
  }

  const specs = directives.map((d) => ({
    directive: d,
    sign: defaultDirection(d, catalog) === "desc" ? -1 : 1,
  }));

  const hasText = parsed.textTerms.length > 0;
  return indexed
    .sort((a, b) => {
      for (const { directive, sign } of specs) {
        const va = readSortValue(a.entry, directive, catalog, opened);
        const vb = readSortValue(b.entry, directive, catalog, opened);
        if (va === undefined && vb === undefined) continue;
        // Missing values always go last regardless of direction
        if (va === undefined) return 1;
        if (vb === undefined) return -1;
        const cmp = compareValues(va, vb);
        if (cmp !== 0) return cmp * sign;
      }
      // Preserve relevance tie-breaking for explicit sorts on text queries, then modified desc.
      if (hasText && b.entry.score !== a.entry.score) {
        return b.entry.score - a.entry.score;
      }
      return (
        noteModified(b.entry.note) - noteModified(a.entry.note) || a.index - b.index
      );
    })
    .map((x) => x.entry);
}

// ------------------------------------------------------------------ grouping

export type ResultGroup = {
  /** Stable key for collapse/expand state. */
  key: string;
  label: string;
  /** Number of unique notes in this group (including subgroups). */
  count: number;
  /** Direct items when this is a leaf group. */
  items: RankedNote[];
  /** Nested subgroups when multiple `group:` directives are specified. */
  groups: ResultGroup[];
  /** True for the trailing missing-value group ("No …"). */
  empty?: boolean;
  /** Property id that produced THIS group level (not ancestors). */
  propertyId?: string;
  /** Normalized tag name when THIS group level is `group:tag`. */
  tagName?: string;
  /** Non-empty path segments ONLY when THIS group level is `group:path`. */
  pathSegments?: string[];
  /** Optional initial property value for THIS group level. */
  initial?: PropertyValue;
  /** Accumulated tags from this group and all ancestor `group:tag` levels. */
  inheritedTags: string[];
  /** Accumulated property values from this group and all ancestor levels. */
  inheritedProperties: Record<string, PropertyValue>;
};

function formatDateBucket(ms: number, bucket: DateBucket): { key: string; label: string } {
  const date = new Date(ms);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  if (bucket === "year") return { key: String(year), label: String(year) };
  if (bucket === "month") {
    const label = date.toLocaleDateString(undefined, { year: "numeric", month: "long" });
    return { key: `${year}-${month}`, label };
  }
  if (bucket === "week") {
    // ISO week start (Monday)
    const d = new Date(year, date.getMonth(), date.getDate());
    const diff = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - diff);
    const wy = d.getFullYear();
    const wm = String(d.getMonth() + 1).padStart(2, "0");
    const wd = String(d.getDate()).padStart(2, "0");
    return { key: `${wy}-${wm}-${wd}`, label: `Week of ${wy}-${wm}-${wd}` };
  }
  return { key: `${year}-${month}-${day}`, label: `${year}-${month}-${day}` };
}

function parseTimestamp(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const text = value.trim();
    const parsed = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00:00` : text);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

type GroupBucketEntry = {
  key: string;
  label: string;
  sortKey?: string;
  propertyId?: string;
  tagName?: string;
  pathSegments?: string[];
  initial?: PropertyValue;
};

function bucketsForNote(
  note: Note,
  directive: GroupDirective,
  catalog: PropertyCatalog,
): { buckets: GroupBucketEntry[]; emptyLabel: string; isDate: boolean; property?: Property } {
  if (directive.field === "tag") {
    const tags = readTags(note);
    return {
      buckets: tags.map((tag) => ({
        key: `tag:${normalizeTag(tag)}`,
        label: `#${tag}`,
        sortKey: tag.toLowerCase(),
        tagName: normalizeTag(tag),
      })),
      emptyLabel: "No tags",
      isDate: false,
    };
  }

  if (directive.field === "kind") {
    const raw = String(note.properties.kind ?? "");
    return {
      buckets: raw
        ? [{ key: `kind:${raw}`, label: kindLabel(raw) || raw, sortKey: raw }]
        : [],
      emptyLabel: "No kind",
      isDate: false,
    };
  }

  const prop = directive.property;
  if (!prop) {
    return { buckets: [], emptyLabel: `No ${directive.field}`, isDate: false };
  }

  const isDate =
    catalog.isTypeOf(prop.type, "date") ||
    catalog.isTypeOf(prop.type, "datetime") ||
    directive.field === "modified" ||
    directive.field === "created";
  const isChoice =
    catalog.isTypeOf(prop.type, "select") || catalog.isTypeOf(prop.type, "multi-select");
  const isMany =
    catalog.isTypeOf(prop.type, "list") ||
    catalog.isTypeOf(prop.type, "set") ||
    catalog.isTypeOf(prop.type, "multi-select");
  const settable = prop.access === "editable" && !catalog.get(prop.id)?.read;

  const raw = catalog.read(note, prop.id);
  const values: Scalar[] =
    raw === undefined || raw === null
      ? []
      : (Array.isArray(raw) ? raw : [raw]).filter(
          (v): v is Scalar =>
            (typeof v === "string" || typeof v === "number" || typeof v === "boolean") &&
            v !== "",
        );

  if (catalog.isTypeOf(prop.type, "checkbox")) {
    const checked = values.some((v) => v === true || v === "true");
    return {
      buckets: [
        {
          key: `${prop.id}:${checked}`,
          label: checked ? prop.name : `Not ${prop.name}`,
          sortKey: checked ? "0" : "1",
          ...(settable && { initial: checked }),
        },
      ],
      emptyLabel: `No ${prop.name}`,
      isDate: false,
      property: prop,
    };
  }

  const seen = new Set<string>();
  const buckets: GroupBucketEntry[] = [];
  for (const val of values) {
    if (isDate) {
      const ts = parseTimestamp(val);
      if (ts === undefined) continue;
      const bucket = formatDateBucket(ts, directive.bucket ?? "day");
      const key = `${prop.id}:${bucket.key}`;
      if (seen.has(key)) continue;
      seen.add(key);
      buckets.push({
        key,
        label: bucket.label,
        sortKey: bucket.key,
        propertyId: prop.id,
        ...(settable && { initial: noteDateKey(ts) }),
      });
      continue;
    }
    const key = `${prop.id}:${String(val)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = catalog.toText(prop.type, isMany && !isChoice ? [val] : val) || String(val);
    const pathSegments =
      prop.id === "path"
        ? String(val)
            .split("/")
            .map((seg) => seg.trim())
            .filter(Boolean)
        : undefined;
    buckets.push({
      key,
      label,
      sortKey: String(val),
      propertyId: prop.id,
      ...(pathSegments?.length && { pathSegments }),
      ...(settable && { initial: isMany ? [val] : val }),
    });
  }

  return {
    buckets,
    emptyLabel: `No ${prop.name}`,
    isDate,
    property: prop,
  };
}

function uniqueNoteCount(group: ResultGroup): number {
  const ids = new Set<string>();
  const walk = (g: ResultGroup) => {
    for (const item of g.items) ids.add(item.note.id);
    for (const child of g.groups) walk(child);
  };
  walk(group);
  return ids.size;
}

const maxGroupDepth = 4;
const maxTotalGroups = 200;

/** Deduplicate repeated `group:` directives (e.g. `group:tag group:tag`) and cap nesting depth. */
function sanitizeGroupDirectives(directives: readonly GroupDirective[]): GroupDirective[] {
  const seen = new Set<string>();
  const out: GroupDirective[] = [];
  for (const d of directives) {
    const sig = `${d.field}:${d.bucket ?? ""}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(d);
    if (out.length >= maxGroupDepth) break;
  }
  return out;
}

/**
 * Recursively group globally-sorted notes by one or more `group:` directives.
 * Preserves note order within each group. Missing-value groups always come last.
 *
 * Deduplicates repeated directives and bounds nested subgroup expansion so
 * pathological queries never freeze the UI — when the nesting budget is
 * reached, groups fall back cleanly to complete leaf groups so no notes are
 * ever silently dropped.
 */
export function groupRankedNotes(
  items: readonly RankedNote[],
  directives: readonly GroupDirective[],
  catalog: PropertyCatalog,
  prefix = "",
  budget = { remaining: maxTotalGroups },
  inherited: { tags: readonly string[]; properties: Record<string, PropertyValue> } = {
    tags: [],
    properties: {},
  },
): ResultGroup[] {
  const clean = prefix ? directives : sanitizeGroupDirectives(directives);
  if (!clean.length) return [];
  const [first, ...rest] = clean;
  if (!first) return [];

  const bucketsMap = new Map<
    string,
    { entry: GroupBucketEntry; items: RankedNote[] }
  >();
  const missing: RankedNote[] = [];
  let emptyLabel = `No ${first.property?.name ?? first.field}`;
  let isDate = false;
  let property: Property | undefined = first.property;

  for (const item of items) {
    const resolved = bucketsForNote(item.note, first, catalog);
    emptyLabel = resolved.emptyLabel;
    isDate = resolved.isDate;
    property = resolved.property;
    if (!resolved.buckets.length) {
      missing.push(item);
      continue;
    }
    for (const b of resolved.buckets) {
      let existing = bucketsMap.get(b.key);
      if (!existing) {
        existing = { entry: b, items: [] };
        bucketsMap.set(b.key, existing);
      }
      existing.items.push(item);
    }
  }

  const choiceOrder =
    property &&
    (catalog.isTypeOf(property.type, "select") ||
      catalog.isTypeOf(property.type, "multi-select"))
      ? optionsOf(property.type).map((o) => `${property!.id}:${o.id}`)
      : null;

  const sortedEntries = [...bucketsMap.values()].sort((a, b) => {
    if (choiceOrder) {
      const oa = choiceOrder.indexOf(a.entry.key);
      const ob = choiceOrder.indexOf(b.entry.key);
      if (oa !== ob) {
        if (oa < 0) return 1;
        if (ob < 0) return -1;
        return oa - ob;
      }
    }
    if (isDate) {
      return (b.entry.sortKey ?? b.entry.key).localeCompare(a.entry.sortKey ?? a.entry.key);
    }
    return a.entry.label.localeCompare(b.entry.label, undefined, {
      sensitivity: "base",
      numeric: true,
    });
  });

  const makeGroup = (
    key: string,
    label: string,
    groupItems: RankedNote[],
    meta: {
      empty?: boolean;
      propertyId?: string;
      tagName?: string;
      pathSegments?: string[];
      initial?: PropertyValue;
    } = {},
  ): ResultGroup => {
    const fullKey = prefix ? `${prefix}/${key}` : key;
    const inheritedTags = meta.tagName
      ? [...new Set([...inherited.tags, meta.tagName])]
      : [...inherited.tags];
    const inheritedProperties =
      meta.propertyId && meta.initial !== undefined
        ? { ...inherited.properties, [meta.propertyId]: meta.initial }
        : { ...inherited.properties };
    // Only recurse into subgroups if the nesting budget still allows it;
    // otherwise keep this group as a complete leaf so every note remains visible.
    const canNest = rest.length > 0 && budget.remaining > 0;
    const children = canNest
      ? groupRankedNotes(groupItems, rest, catalog, fullKey, budget, {
          tags: inheritedTags,
          properties: inheritedProperties,
        })
      : [];
    const group: ResultGroup = {
      key: fullKey,
      label,
      count: children.length ? 0 : groupItems.length,
      items: children.length ? [] : groupItems,
      groups: children,
      ...(meta.empty && { empty: true }),
      ...(meta.propertyId && { propertyId: meta.propertyId }),
      ...(meta.tagName && { tagName: meta.tagName }),
      ...(meta.pathSegments && { pathSegments: meta.pathSegments }),
      ...(meta.initial !== undefined && { initial: meta.initial }),
      inheritedTags,
      inheritedProperties,
    };
    if (children.length) group.count = uniqueNoteCount(group);
    return group;
  };

  // Account for all groups at this level against the nesting budget so deeper
  // levels stop expanding cleanly once budget is spent, while never dropping
  // groups at the current level.
  budget.remaining = Math.max(0, budget.remaining - sortedEntries.length - (missing.length ? 1 : 0));

  const groups: ResultGroup[] = sortedEntries.map(({ entry, items: groupItems }) =>
    makeGroup(entry.key, entry.label, groupItems, {
      propertyId: entry.propertyId,
      tagName: entry.tagName,
      pathSegments: entry.pathSegments,
      initial: entry.initial,
    }),
  );

  if (missing.length) {
    groups.push(
      makeGroup(`${first.field}:${emptyGroupKey}`, emptyLabel, missing, { empty: true }),
    );
  }

  return groups;
}

// ------------------------------------------------------- end-to-end pipeline

export type QueryPipelineResult = {
  parsed: ParsedUnifiedQuery;
  /** Eligible notes after structured filters (before text ranking / limit). */
  eligible: Note[];
  /** Globally sorted, unique, limited results. */
  results: RankedNote[];
  /** Unique note count (never double-counts notes in multiple tag groups). */
  totalUnique: number;
  /** Grouped results when `group:` modifiers are present; empty array otherwise. */
  groups: ResultGroup[];
};

/** Shared snippet text for a search result (matching canvas element text or note preview). */
export function resultSnippet(entry: RankedNote): string {
  if (entry.match) {
    const text = elementSearchText(entry.match).trim();
    if (text) return text;
  }
  return notePreview(entry.note) ?? "";
}

/**
 * Execute the complete unified query pipeline:
 * 1. Evaluate structured filters first → `eligible` notes
 * 2. If free text is present, run lexical search + blend optional semantic hits
 * 3. Sort globally (defaulting to relevance / modified / opened)
 * 4. Apply `limit:N` to globally sorted unique notes
 * 5. Group into collapsible (optionally nested) `ResultGroup[]`
 */
export function runQueryPipeline(options: {
  notes: readonly Note[];
  parsed: ParsedUnifiedQuery;
  catalog: PropertyCatalog;
  /** Optional pre-filtered eligible notes (avoids filtering twice in search sessions). */
  eligible?: readonly Note[];
  semanticHits?: readonly SemanticHit[];
  opened?: LastOpened;
  now?: number;
}): QueryPipelineResult {
  const { notes, parsed, catalog, semanticHits, opened, now = Date.now() } = options;

  if (!parsed.valid || parsed.commandMode) {
    return {
      parsed,
      eligible: [],
      results: [],
      totalUnique: 0,
      groups: [],
    };
  }

  // 1. Structured filters first (reusing precomputed eligible notes when supplied)
  const eligible = options.eligible
    ? [...options.eligible]
    : parsed.hasStructuredFilter
      ? notes.filter((note) => parsed.match(note, undefined, now))
      : [...notes];

  // 2. Lexical + optional semantic merge (only when free text is present)
  let ranked: RankedNote[];
  if (parsed.textTerms.length > 0) {
    const lexical = lexicalSearchEligible(eligible, parsed.textTerms);
    ranked =
      semanticHits && semanticHits.length > 0
        ? mergeSemantic(lexical, semanticHits, eligible, parsed.textTerms)
        : lexical;
  } else {
    ranked = eligible.map((note) => ({ note, score: 0 }));
  }

  // 3. Sort globally
  const sorted = sortRankedNotes(ranked, parsed, catalog, opened);

  // 4. Limit globally sorted unique notes BEFORE grouping
  const limited = parsed.modifiers.limit
    ? sorted.slice(0, parsed.modifiers.limit.value)
    : sorted;

  // 5. Group (preserving order within each group)
  const groups = parsed.modifiers.groups.length
    ? groupRankedNotes(limited, parsed.modifiers.groups, catalog)
    : [];

  return {
    parsed,
    eligible,
    results: limited,
    totalUnique: limited.length,
    groups,
  };
}
