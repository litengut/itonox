import { needsIndex } from "./aiIndex";
import {
  kindLabel,
  noteCreationDate,
  noteDateKey,
  noteModified,
  noteSearchParts,
  notePreview,
  noteText,
  noteTitle,
  type Note,
  type SearchPart,
} from "@nox/core/notes";
import {
  optionsOf,
  type Property,
  type PropertyCatalog,
  type PropertyValue,
  type Scalar,
} from "@nox/core/properties";
import { indexSearchText, scoreSearchTermShared, searchTerm, type SearchTerm } from "./fuzzySearch";
import { emptyGroupKey } from "./query";
import { mergeSemantic, type RankedNote, type SemanticHit } from "./semantic";
import type { SortDirection } from "./sorting";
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

type FieldScores = [title: number, tags: number, body: number, ai: number];

type NoteIndex = ReturnType<typeof indexNote> & {
  /** What the last search over these terms found. */
  outcome?: { key: string; matched: boolean; score: number; match: () => SearchPart | undefined };
  /** Each field's score for recently searched terms (-1: not worked out). */
  recent: Map<string, FieldScores>;
};

type IndexedPart = { part: SearchPart; index: ReturnType<typeof indexSearchText> };

const noteIndexes = new WeakMap<Note, NoteIndex>();
const partIndexes = new WeakMap<Note, IndexedPart[]>();
/** The parts last indexed for a note id, so an edit only indexes the parts it changed. */
const partHistory = new Map<string, IndexedPart[]>();
const partHistoryLimit = 4096;
const recentTermLimit = 6;
/** The terms searched most recently, newest last. */
let recentTerms: string[] = [];

function indexedParts(note: Note) {
  let indexed = partIndexes.get(note);
  if (!indexed) {
    const before = partHistory.get(note.id);
    indexed = noteSearchParts(note).map((part, position) => {
      const old = before?.[position];
      return {
        part,
        index:
          old && old.part.ref === part.ref && old.part.text === part.text
            ? old.index
            : indexSearchText(part.text),
      };
    });
    partIndexes.set(note, indexed);
    partHistory.delete(note.id);
    partHistory.set(note.id, indexed);
    if (partHistory.size > partHistoryLimit) partHistory.delete(partHistory.keys().next().value!);
  }
  return indexed;
}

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

  const key = terms.join("\0");
  const searches = terms.map(searchTerm);
  // A word that contains a term contains every shorter term inside it: a note
  // that missed the shorter term outright cannot hold this one as text.
  const shorter = terms.map((term) =>
    recentTerms.filter((earlier) => earlier !== term && term.includes(earlier)),
  );
  recentTerms = [...recentTerms.filter((earlier) => !terms.includes(earlier)), ...terms].slice(
    -recentTermLimit,
  );
  const out: RankedNote[] = [];
  for (const note of eligibleNotes) {
    let found = noteIndexes.get(note);
    if (!found) {
      found = { ...indexNote(note), recent: new Map() };
      noteIndexes.set(note, found);
    }
    const index = found;
    if (index.outcome?.key === key) {
      const { matched, score, match } = index.outcome;
      if (matched) out.push(lexicalResult(note, score, match));
      continue;
    }

    let score = 0;
    let matchedAll = true;
    for (let at = 0; at < searches.length; at++) {
      const search = searches[at]!;
      const scores: FieldScores = [-1, -1, -1, -1];
      const titleScore = scoreField(index, scores, 0, index.title, search, shorter[at]!);
      let termScore: number;
      if (titleScore === 4) {
        termScore = 44;
      } else {
        termScore = titleScore ? titleScore * 10 + 4 : 0;
        const tagsScore = scoreField(index, scores, 1, index.tags, search, shorter[at]!) * 10;
        if (tagsScore > termScore) termScore = tagsScore;
        // The AI text scores at most 32 and the body at most 40.
        if (termScore < 32) {
          const aiScore = scoreField(index, scores, 3, index.ai, search, shorter[at]!) * 8;
          if (aiScore > termScore) termScore = aiScore;
        }
        if (termScore < 40) {
          const bodyScore = scoreField(index, scores, 2, index.body, search, shorter[at]!) * 10;
          if (bodyScore > termScore) termScore = bodyScore;
        }
      }
      index.recent.delete(search.term);
      index.recent.set(search.term, scores);
      if (index.recent.size > recentTermLimit)
        index.recent.delete(index.recent.keys().next().value!);
      if (!termScore) {
        matchedAll = false;
        break;
      }
      score += termScore;
    }
    if (!matchedAll) {
      index.outcome = { key, matched: false, score: 0, match: () => undefined };
      continue;
    }

    const match = lazily(() => bestPart(note, searches));
    index.outcome = { key, matched: true, score, match };
    out.push(lexicalResult(note, score, match));
  }

  return out;
}

function lazily<T>(compute: () => T): () => T {
  let value: T;
  let done = false;
  return () => {
    if (!done) {
      value = compute();
      done = true;
    }
    return value;
  };
}

/** The best matching part is only looked for once a result is asked for it. */
function lexicalResult(
  note: Note,
  score: number,
  match: () => SearchPart | undefined,
): RankedNote {
  return {
    note,
    score,
    source: "lexical",
    get match() {
      return match();
    },
  };
}

/** The first part with the highest score, for the canvas element or section to open. */
function bestPart(note: Note, searches: readonly SearchTerm[]) {
  const maxPartScore = 4 * searches.length;
  let match: SearchPart | undefined;
  let bestPartScore = 0;
  for (const { part, index } of indexedParts(note)) {
    let partScore = 0;
    for (const search of searches) partScore += scoreSearchTermShared(index, search);
    if (partScore > bestPartScore) {
      match = part;
      bestPartScore = partScore;
      // No later part can score higher.
      if (bestPartScore === maxPartScore) break;
    }
  }
  return match;
}

/** One field's score for a term; `shorter` are the recent terms inside it. */
function scoreField(
  index: NoteIndex,
  scores: FieldScores,
  which: number,
  field: NoteIndex["title"],
  search: SearchTerm,
  shorter: readonly string[],
) {
  let direct = true;
  for (const earlier of shorter) {
    const prior = index.recent.get(earlier)?.[which];
    if (prior !== undefined && prior >= 0 && prior < 3) {
      direct = false;
      break;
    }
  }
  return (scores[which] = scoreSearchTermShared(field, search, direct));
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

let collator: Intl.Collator | undefined;

/** Numbers, then text in the user's language, ignoring case and accents, with digits as numbers. */
function compareValues(a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  collator ??= new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  return collator.compare(String(a), String(b));
}

const unread = Symbol("unread");

type SortRow = {
  entry: RankedNote;
  index: number;
  modified: number;
  activity: number;
  /** The value of each `sort:` directive, read when a comparison first needs it. */
  values: (number | string | undefined | typeof unread)[];
};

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
  const rows: SortRow[] = items.map((entry, index) => ({
    entry,
    index,
    modified: noteModified(entry.note),
    activity: 0,
    values: directives.length ? Array(directives.length).fill(unread) : [],
  }));

  if (!directives.length) {
    if (parsed.textTerms.length > 0) {
      // Relevance descending, tie-break by modified descending
      return rows
        .sort(
          (a, b) =>
            b.entry.score - a.entry.score || b.modified - a.modified || a.index - b.index,
        )
        .map((x) => x.entry);
    }
    if (parsed.hasStructuredFilter) {
      // Filter-only default: modified descending
      return rows
        .sort((a, b) => b.modified - a.modified || a.index - b.index)
        .map((x) => x.entry);
    }
    // Empty query default: recently opened (lastActivityAt) descending
    for (const row of rows) row.activity = Math.max(opened[row.entry.note.id] ?? 0, row.modified);
    return rows
      .sort((a, b) => b.activity - a.activity || a.index - b.index)
      .map((x) => x.entry);
  }

  const specs = directives.map((d) => ({
    directive: d,
    sign: defaultDirection(d, catalog) === "desc" ? -1 : 1,
  }));
  const valueOf = (row: SortRow, at: number) => {
    const known = row.values[at];
    if (known !== unread) return known;
    return (row.values[at] = readSortValue(row.entry, specs[at]!.directive, catalog, opened));
  };

  const hasText = parsed.textTerms.length > 0;
  return rows
    .sort((a, b) => {
      for (let at = 0; at < specs.length; at++) {
        const va = valueOf(a, at);
        const vb = valueOf(b, at);
        if (va === undefined && vb === undefined) continue;
        // Missing values always go last regardless of direction
        if (va === undefined) return 1;
        if (vb === undefined) return -1;
        const cmp = compareValues(va, vb);
        if (cmp !== 0) return cmp * specs[at]!.sign;
      }
      // Preserve relevance tie-breaking for explicit sorts on text queries, then modified desc.
      if (hasText && b.entry.score !== a.entry.score) {
        return b.entry.score - a.entry.score;
      }
      return b.modified - a.modified || a.index - b.index;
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
    return compareValues(a.entry.label, b.entry.label);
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

/** Shared snippet text for a search result (matching part text or note preview). */
export function resultSnippet(entry: RankedNote): string {
  if (entry.match) {
    const text = entry.match.text.trim();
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
