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
