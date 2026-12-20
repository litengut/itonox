/**
 * Ranking for the command palette, modelled on T3 Code's palette search.
 *
 * - Every match gets a quality, bucketed into match classes: whole name, word
 *   (whole word or word start), mid-word or typo.
 * - Groups (command categories, suggestions, notes) sit by their best match
 *   class; equal classes keep the order they were given (commands first).
 * - Inside a group, remembered picks and use reorder items of the same match
 *   class, never lifting a weaker class over a stronger one.
 * - Typos count only when nothing matches at a word start.
 */
import { indexSearchText, normalizeSearch, scoreSearchTerm } from "./fuzzySearch";

// ------------------------------------------------------------------ quality

/** The query is the whole name ("new canvas" → "New canvas"). */
export const WHOLE_NAME = 1.5;
export const WHOLE_WORD = 1;
export const WORD_START = 0.8;
export const TYPO = 0.45;
export const MID_WORD = 0.3;
/** A match only in hidden keywords counts this much of a name match. */
const KEYWORD_WEIGHT = 0.6;
/** Keyword-only matches never lift their group past this quality. */
const KEYWORD_GROUP_QUALITY = 0.65;

/** Rows a group shows next to matching notes, and suggestions always. */
export const PALETTE_SECONDARY_LIMIT = 3;
/** Notes shown while searching. */
export const PALETTE_NOTE_LIMIT = 20;

export type PaletteMatch = {
  /** Match quality: see the constants above. */
  quality: number;
  /** The quality its group ranks by, when lower than `quality`. */
  groupQuality?: number;
  /** Every term matched at a word start. */
  strong: boolean;
  /** Quality × use: orders items of one match class. */
  score: number;
  use?: number;
  /** When this item was last picked for a similar query. */
  pickedAt?: number;
  /** It was picked for exactly this query. */
  pickedExactly?: boolean;
};

const fieldCache = new Map<string, ReturnType<typeof indexSearchText>>();
const FIELD_CACHE_LIMIT = 20_000;

function field(text: string) {
  let index = fieldCache.get(text);
  if (!index) {
    if (fieldCache.size >= FIELD_CACHE_LIMIT) fieldCache.clear();
    index = indexSearchText(text);
    fieldCache.set(text, index);
  }
  return index;
}

const joinedWords = new WeakMap<ReturnType<typeof indexSearchText>, string>();

/** The text's words joined by single spaces, to compare with the terms. */
function wordsOf(index: ReturnType<typeof indexSearchText>): string {
  let words = joinedWords.get(index);
  if (words === undefined) {
    words = (index.text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(" ");
    joinedWords.set(index, words);
  }
  return words;
}

function termQuality(
  index: ReturnType<typeof indexSearchText>,
  term: string,
  typos: boolean,
): { quality: number; start: boolean } | null {
  const score = scoreSearchTerm(index, term);
  if (score === 4) return { quality: WHOLE_WORD, start: true };
  if (score === 3) {
    for (const word of index.words)
      if (word.startsWith(term)) return { quality: WORD_START, start: true };
    // A term with punctuation ("c++", "to-do") may start a word in the text.
    const at = index.text.indexOf(term);
    const startsWord = at === 0 || /[^\p{L}\p{M}\p{N}]/u.test(index.text[at - 1] ?? "");
    return { quality: startsWord ? WORD_START : MID_WORD, start: startsWord };
  }
  if (score > 0 && typos) return { quality: TYPO, start: false };
  return null;
}

/**
 * How well `terms` (already normalized, see `searchTerms`) match `text`: the
 * mean of each term's quality, lifted to `WHOLE_NAME` when the terms are the
 * whole text. Null when any term misses.
 */
export function matchText(
  text: string,
  terms: readonly string[],
  options: { typos?: boolean } = {},
): { quality: number; strong: boolean } | null {
  if (!terms.length) return null;
  const index = field(text);
  let total = 0;
  let strong = true;
  for (const term of terms) {
    const match = termQuality(index, term, options.typos ?? false);
    if (!match) return null;
    total += match.quality;
    strong &&= match.start;
  }
  const quality = total / terms.length;
  if (strong && wordsOf(index) === terms.join(" ")) return { quality: WHOLE_NAME, strong };
  return { quality, strong };
}

/**
 * Matches a name and its hidden keywords. A keyword-only match ranks below a
 * name match, and never lifts its group past a group whose names match.
 */
export function matchNamed(
  name: string,
  keywords: readonly string[] | undefined,
  terms: readonly string[],
  options: { typos?: boolean } = {},
): { quality: number; strong: boolean; groupQuality?: number } | null {
  const named = matchText(name, terms, options);
  if (named || !keywords?.length) return named;
  const hidden = matchText(`${name} ${keywords.join(" ")}`, terms, options);
  if (!hidden) return null;
  const quality = hidden.quality * KEYWORD_WEIGHT;
  return {
    quality,
    strong: hidden.strong,
    groupQuality: Math.min(quality, KEYWORD_GROUP_QUALITY),
  };
}

// Whole words and word starts share a class, so "Compact" does not lift a
// group over "Compaction".
export function matchClass(quality: number): number {
  return quality >= WHOLE_NAME ? 3 : quality >= 0.7 ? 2 : quality >= 0.4 ? 1 : 0;
}

/**
 * Picks reorder word matches without passing whole-name matches; use reorders
 * equal match classes without crossing classes.
 */
export function comparePaletteMatches(left: PaletteMatch, right: PaletteMatch): number {
  const rightClass = matchClass(right.quality);
  const leftClass = matchClass(left.quality);
  let delta = Math.min(rightClass, 2) - Math.min(leftClass, 2);
  if (delta) return delta;
  delta =
    (right.pickedExactly ? (right.pickedAt ?? 0) : 0) -
    (left.pickedExactly ? (left.pickedAt ?? 0) : 0);
  if (delta) return delta;
  delta = rightClass - leftClass;
  if (delta) return delta;
  delta = (right.pickedAt ?? 0) - (left.pickedAt ?? 0);
  if (delta) return delta;
  delta =
    (right.quality >= WHOLE_WORD ? 1 : 0) - (left.quality >= WHOLE_WORD ? 1 : 0);
  if (delta) return delta;
  delta = right.score - left.score;
  if (delta) return delta;
  return (right.use ?? 0) - (left.use ?? 0);
}

export type RankedGroup<G, T> = {
  group: G;
  ranked: { item: T; match: PaletteMatch }[];
};

/**
 * Ranks items inside each group and orders the groups by their best match
 * class; equal classes keep the given group order. Typos are tried only when
 * nothing matched at a word start. `limit` caps a group's rows.
 */
export function rankPaletteGroups<G, T>(
  groups: readonly { group: G; items: readonly T[]; limit?: number }[],
  score: (item: T, options: { typos: boolean }, group: G) => PaletteMatch | null,
): RankedGroup<G, T>[] {
  const rank = (typos: boolean) => {
    let hasStrong = false;
    const matched: { group: G; items: { item: T; match: PaletteMatch; order: number }[]; best: number; order: number; limit?: number }[] = [];
    groups.forEach(({ group, items, limit }, groupIndex) => {
      const kept: { item: T; match: PaletteMatch; order: number }[] = [];
      let best = -1;
      items.forEach((item, order) => {
        const match = score(item, { typos }, group);
        if (!match) return;
        if (match.strong) hasStrong = true;
        best = Math.max(best, matchClass(match.groupQuality ?? match.quality));
        kept.push({ item, match, order });
      });
      if (best >= 0) matched.push({ group, items: kept, best, order: groupIndex, limit });
    });
    return { hasStrong, matched };
  };

  let result = rank(false);
  if (!result.hasStrong) result = rank(true);
  return result.matched
    .sort((a, b) => b.best - a.best || a.order - b.order)
    .map(({ group, items, limit }) => ({
      group,
      ranked: items
        .sort((a, b) => comparePaletteMatches(a.match, b.match) || a.order - b.order)
        .slice(0, limit ?? Infinity)
        .map(({ item, match }) => ({ item, match })),
    }));
}

// ---------------------------------------------------------- picks and use

const DAY_MS = 24 * 60 * 60 * 1000;
/** Use and picks halve every two weeks. */
export const PALETTE_HALF_LIFE_MS = 14 * DAY_MS;
/** Runs closer together than this count once toward use. */
const USE_DEDUPE_MS = 10 * 60 * 1000;
const PICKS_PER_ITEM = 3;
const PICK_QUERY_MAX_LENGTH = 32;
const PICK_MAX_AGE_MS = 90 * DAY_MS;
const MAX_REMEMBERED_ITEMS = 500;
/** Use lifts an item's score at most this much (1 = never used). */
export const USE_BOOST_LIMIT = 2.5;

export function decay(ageMs: number): number {
  return 2 ** (-Math.max(0, ageMs) / PALETTE_HALF_LIFE_MS);
}

/** A query as picks store and compare it: normalized words, cut short. */
export function pickedQuery(query: string): string {
  // Asked for every row with the same text, so the last answer is kept.
  if (query !== lastPicked.query) {
    lastPicked = {
      query,
      picked: normalizeSearch(query).replace(/\s+/g, " ").trim().slice(0, PICK_QUERY_MAX_LENGTH).trim(),
    };
  }
  return lastPicked.picked;
}
let lastPicked = { query: "", picked: "" };

type Remembered = {
  picks?: { query: string; at: number }[];
  use?: { score: number; at: number };
};
type MemoryData = Record<string, Remembered>;

type MemoryStorage = Pick<Storage, "getItem" | "setItem">;

const STORAGE_KEY = "itonox.palette.memory";

function browserStorage(): MemoryStorage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/**
 * What the palette remembers on this device: which item was picked for which
 * query (picks) and how often items run (use). Ids are the caller's
 * ("command:note.delete", "note:abc").
 */
export function createPaletteMemory(storage: MemoryStorage | undefined = browserStorage()) {
  let data: MemoryData = {};
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed as MemoryData;
  } catch {}

  function save() {
    const ids = Object.keys(data);
    if (ids.length > MAX_REMEMBERED_ITEMS) {
      const last = (id: string) =>
        Math.max(data[id]?.use?.at ?? 0, ...(data[id]?.picks ?? []).map((pick) => pick.at));
      for (const id of ids.sort((a, b) => last(a) - last(b)).slice(0, ids.length - MAX_REMEMBERED_ITEMS))
        delete data[id];
    }
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {}
  }

  return {
    /** The item `id` was chosen after typing `query`. */
    record(query: string, id: string, now = Date.now()) {
      const entry = (data[id] ??= {});
      const use = entry.use;
      entry.use =
        use && now - use.at < USE_DEDUPE_MS
          ? { score: use.score * decay(now - use.at), at: now }
          : { score: (use ? use.score * decay(now - use.at) : 0) + 1, at: now };
      const picked = pickedQuery(query);
      if (picked) {
        entry.picks = [
          { query: picked, at: now },
          ...(entry.picks ?? []).filter((pick) => pick.query !== picked),
        ].slice(0, PICKS_PER_ITEM);
      }
      save();
    },
    /**
     * The latest pick of `id` for this query, or for one that starts with it
     * or that it starts with ("del" counts for "de" and "dele").
     */
    pick(query: string, id: string, now = Date.now()) {
      const picked = pickedQuery(query);
      if (!picked) return undefined;
      let best: { at: number; exact: boolean } | undefined;
      for (const pick of data[id]?.picks ?? []) {
        if (now - pick.at > PICK_MAX_AGE_MS) continue;
        const exact = pick.query === picked;
        if (!exact && !pick.query.startsWith(picked) && !picked.startsWith(pick.query)) continue;
        if (!best || (exact && !best.exact) || (exact === best.exact && pick.at > best.at))
          best = { at: pick.at, exact };
      }
      return best;
    },
    /** Decayed run count, 0 for items never run from the palette. */
    uses(id: string, now = Date.now()) {
      const use = data[id]?.use;
      return use ? use.score * decay(now - use.at) : 0;
    },
    /** When `id` last ran from the palette (0 if never). */
    lastUsed(id: string) {
      return data[id]?.use?.at ?? 0;
    },
  };
}

export type PaletteMemory = ReturnType<typeof createPaletteMemory>;

/**
 * How much use lifts an item: 1 when never used, about 2 when used today, up
 * to `USE_BOOST_LIMIT` when used often. `lastAt` is the latest activity.
 */
export function useBoost(lastAt: number, runs: number, now = Date.now()): number {
  const recency = lastAt > 0 ? decay(now - lastAt) : 0;
  const often = runs > 0 ? 0.5 * Math.log2(1 + runs) : 0;
  return 1 + recency + often;
}

/** A full match: quality, picks and use for `id`. */
export function paletteMatch(
  base: { quality: number; strong: boolean; groupQuality?: number },
  id: string,
  query: string,
  memory: PaletteMemory,
  options: { lastAt?: number; now?: number } = {},
): PaletteMatch {
  const now = options.now ?? Date.now();
  const use = useBoost(
    Math.max(options.lastAt ?? 0, memory.lastUsed(id)),
    memory.uses(id, now),
    now,
  );
  const pick = memory.pick(query, id, now);
  return {
    ...base,
    score: base.quality * Math.min(USE_BOOST_LIMIT, use),
    use,
    ...(pick && { pickedAt: pick.at, pickedExactly: pick.exact }),
  };
}
