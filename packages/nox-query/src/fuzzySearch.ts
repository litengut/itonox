export function normalizeSearch(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC");
}

const wordPattern = /[\p{L}\p{M}\p{N}]+/gu;
const wholeWord = /^[\p{L}\p{M}\p{N}]+$/u;

export function indexSearchText(text: string) {
  const normalized = normalizeSearch(text);
  return {
    text: normalized,
    words: new Set(normalized.match(wordPattern) ?? []),
  };
}

// Only compute cells within the edit budget of the diagonal.
function editDistance(term: string, word: string, limit: number) {
  const outside = limit + 1;
  let previousPrevious = new Array<number>(word.length + 1);
  let previous = Array.from({ length: word.length + 1 }, (_, index) => index);
  let current = new Array<number>(word.length + 1);

  for (let row = 1; row <= term.length; row++) {
    const start = Math.max(1, row - limit);
    const end = Math.min(word.length, row + limit);
    current[start - 1] = start === 1 ? row : outside;
    current[end + 1] = outside;
    for (let column = start; column <= end; column++) {
      const cost = term[row - 1] === word[column - 1] ? 0 : 1;
      current[column] = Math.min(
        previous[column] + 1,
        current[column - 1] + 1,
        previous[column - 1] + cost,
      );
      if (
        row > 1 &&
        column > 1 &&
        term[row - 1] === word[column - 2] &&
        term[row - 2] === word[column - 1]
      ) {
        current[column] = Math.min(
          current[column],
          previousPrevious[column - 2] + 1,
        );
      }
    }
    const reusable = previousPrevious;
    previousPrevious = previous;
    previous = current;
    current = reusable;
  }

  return previous[word.length];
}

export function searchTerms(query: string) {
  return normalizeSearch(query).match(/\S+/g) ?? [];
}

export function scoreSearchTerm(
  index: ReturnType<typeof indexSearchText>,
  term: string,
) {
  if (index.words.has(term)) return 4;
  if (index.text.includes(term)) return 3;
  if (term.length < 4 || !wholeWord.test(term)) return 0;

  const limit = term.length >= 8 ? 2 : 1;
  let best = limit + 1;
  for (const word of index.words) {
    if (Math.abs(term.length - word.length) >= best) continue;
    best = Math.min(best, editDistance(term, word, best - 1));
    if (best === 1) return 2;
  }
  return best <= limit ? 3 - best : 0;
}

// ---------------------------------------------------- shared vocabulary

/** The words of every index a search has looked at, so a typo is measured against each word once. */
type SearchIndex = ReturnType<typeof indexSearchText> & { vocabulary?: number };

type Neighbours = {
  epoch: number;
  /** How much of the vocabulary has been measured. */
  scanned: number;
  /** Words one edit away, then two. */
  near: string[][];
  distance: Map<string, number>;
};

/** A search term, with what the vocabulary knows about it once it needs a typo scan. */
export type SearchTerm = {
  term: string;
  /** Typos only count for whole words of four letters or more. */
  fuzzy: boolean;
  limit: number;
  neighbours?: Neighbours;
};

export function searchTerm(term: string): SearchTerm {
  return {
    term,
    fuzzy: term.length >= 4 && wholeWord.test(term),
    limit: term.length >= 8 ? 2 : 1,
  };
}

const vocabularyLimit = 500_000;
const neighbourLimit = 48;

let vocabularyEpoch = 0;
let vocabularyWords: string[] = [];
let vocabularyMasks = new Int32Array(4096);
let vocabularySeen = new Set<string>();
const neighbourCache = new Map<string, Neighbours>();

/**
 * A set of the letters a word uses. An edit changes at most one letter of the
 * set, so words further apart than the edit budget can be skipped unmeasured.
 */
function letterMask(word: string) {
  let mask = 0;
  for (let index = 0; index < word.length; index++) {
    const code = word.charCodeAt(index);
    mask |= 1 << (code >= 97 && code <= 122 ? code - 97 : 26 + (code % 6));
  }
  return mask;
}

function bitCount(value: number) {
  value -= (value >>> 1) & 0x55555555;
  value = (value & 0x33333333) + ((value >>> 2) & 0x33333333);
  return (((value + (value >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function registerWords(index: SearchIndex) {
  if (vocabularySeen.size + index.words.size > vocabularyLimit) {
    vocabularyEpoch++;
    vocabularyWords = [];
    vocabularySeen = new Set();
    neighbourCache.clear();
  }
  for (const word of index.words) {
    if (vocabularySeen.has(word)) continue;
    vocabularySeen.add(word);
    const at = vocabularyWords.length;
    if (at === vocabularyMasks.length) {
      const grown = new Int32Array(at * 2);
      grown.set(vocabularyMasks);
      vocabularyMasks = grown;
    }
    vocabularyMasks[at] = letterMask(word);
    vocabularyWords.push(word);
  }
  index.vocabulary = vocabularyEpoch;
}

function measure(search: SearchTerm) {
  const { term, limit } = search;
  let found = neighbourCache.get(term);
  if (found) {
    neighbourCache.delete(term);
  } else {
    found = {
      epoch: vocabularyEpoch,
      scanned: 0,
      near: Array.from({ length: limit }, () => []),
      distance: new Map(),
    };
  }
  neighbourCache.set(term, found);
  if (neighbourCache.size > neighbourLimit)
    neighbourCache.delete(neighbourCache.keys().next().value!);
  const words = vocabularyWords;
  if (found.scanned < words.length) {
    const mask = letterMask(term);
    for (let at = found.scanned; at < words.length; at++) {
      const word = words[at]!;
      if (Math.abs(term.length - word.length) > limit) continue;
      const other = vocabularyMasks[at]!;
      if (bitCount(mask & ~other) > limit || bitCount(other & ~mask) > limit) continue;
      const distance = editDistance(term, word, limit);
      if (distance < 1 || distance > limit) continue;
      found.near[distance - 1]!.push(word);
      found.distance.set(word, distance);
    }
    found.scanned = words.length;
  }
  search.neighbours = found;
  return found;
}

/** The typo part of `scoreSearchTerm`, measured against the shared vocabulary instead of scanning the index. */
function scoreTypo(index: SearchIndex, search: SearchTerm) {
  if (index.vocabulary !== vocabularyEpoch) registerWords(index);
  let found = search.neighbours;
  if (!found || found.epoch !== vocabularyEpoch || found.scanned < vocabularyWords.length)
    found = measure(search);
  const { limit } = search;
  if (index.words.size < found.distance.size) {
    let best = limit + 1;
    for (const word of index.words) {
      const distance = found.distance.get(word);
      if (distance === undefined || distance >= best) continue;
      best = distance;
      if (best === 1) break;
    }
    return best <= limit ? 3 - best : 0;
  }
  for (let distance = 1; distance <= limit; distance++) {
    for (const word of found.near[distance - 1]!) {
      if (index.words.has(word)) return 3 - distance;
    }
  }
  return 0;
}

/**
 * Same result as `scoreSearchTerm`, for indexes searched again and again.
 * `direct` is false when the caller knows no word of the index equals or
 * contains the term.
 */
export function scoreSearchTermShared(index: SearchIndex, search: SearchTerm, direct = true) {
  if (direct) {
    if (index.words.has(search.term)) return 4;
    if (index.text.includes(search.term)) return 3;
  }
  return search.fuzzy ? scoreTypo(index, search) : 0;
}

export function rankSearchItems<T>(
  items: T[],
  terms: string[],
  text: (item: T) => string,
) {
  if (!terms.length) return items;
  return items
    .flatMap((item) => {
      const index = indexSearchText(text(item));
      let score = 0;
      for (const term of terms) {
        const match = scoreSearchTerm(index, term);
        if (!match) return [];
        score += match;
      }
      return [{ item, score }];
    })
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}
