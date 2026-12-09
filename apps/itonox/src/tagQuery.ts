import { noteCreationDate, type Note } from "./notes";
import { timeTags } from "./timeTags";

/** Older names of the creation-date tag: `/dates/2026-01-01`, `date:2026-01-01`. */
const legacyCreatedTag = /^(?:\/dates\/|date:)(\d{4}-\d{2}-\d{2})$/i;

export function normalizeTag(tag: string) {
  return tag.toLowerCase().replace(legacyCreatedTag, "created:$1");
}

/** The automatic tag holding a note's creation date, like `created:2026-01-01`. */
export function creationDateTag(note: Note) {
  return `created:${noteCreationDate(note)}`;
}

/** Whether a tag is the automatic creation-date tag. */
export function isCreatedTag(tag: string) {
  return /^created:\d{4}-\d{2}-\d{2}$/.test(tag);
}

/**
 * Rewrites the older `date:` and `/dates/` creation-date terms in a saved
 * query or filter to `created:`.
 */
export function migrateCreatedTerms(expression: string) {
  return expression.replace(
    /(^|[\s&|!(#])(?:\/dates\/|date:)(\d{4}-\d{2}-\d{2})(?=$|[\s&|!()])/gi,
    "$1created:$2",
  );
}

/** A note's own tags plus its automatic ones: creation date, modified and opened. */
export function noteTags(note: Note) {
  return [...(note.tags ?? []), creationDateTag(note), ...timeTags(note)];
}

export function tagQueryTerm(tag: string) {
  return /^[^\s&|!()"#]+$/.test(tag) ? tag : JSON.stringify(tag);
}

type Match = (tags: ReadonlySet<string>) => boolean;
const tokenPattern = /"(?:[^"\\]|\\.)*"|[&|!()]|#?[^\s&|!()"#]+|\S/g;
const operatorPattern = /^[&|!()]$/;

export function parseTagQuery(value: string) {
  const tokens = value.match(tokenPattern) ?? [];
  const named = new Set<string>();
  let index = 0;

  function take(token: string) {
    if (tokens[index] !== token) return false;
    index++;
    return true;
  }

  function operand(): Match {
    if (take("!")) {
      const match = operand();
      return (tags) => !match(tags);
    }
    if (take("(")) {
      const match = expression();
      if (!take(")")) throw new Error("Close the group with ).");
      return match;
    }
    const token = tokens[index++];
    if (!token || token === "#" || operatorPattern.test(token)) {
      throw new Error("Enter a tag or a group in parentheses.");
    }
    let tag = token.replace(/^#/, "");
    if (token.startsWith('"')) {
      try {
        tag = JSON.parse(token);
      } catch {
        throw new Error("Enter a valid tag in double quotes.");
      }
    }
    const normalized = normalizeTag(tag);
    named.add(normalized);
    return (tags) => tags.has(normalized);
  }

  function intersection(): Match {
    const terms = [operand()];
    while (take("&")) terms.push(operand());
    return (tags) => terms.every((match) => match(tags));
  }

  function expression(): Match {
    const terms = [intersection()];
    while (take("|")) terms.push(intersection());
    return (tags) => terms.some((match) => match(tags));
  }

  try {
    const match = tokens.length ? expression() : () => true;
    if (index < tokens.length) throw new Error("Join tags with & or |.");
    return { match, terms: named as ReadonlySet<string>, error: null };
  } catch (error) {
    return {
      match: null,
      terms: new Set<string>() as ReadonlySet<string>,
      error:
        error instanceof RangeError
          ? "This query has too many nested groups."
          : (error as Error).message,
    };
  }
}

/**
 * Tags a new note needs to match `expression`: `base` plus the fewest query
 * terms that make it match. Falls back to `base` when no choice of terms can
 * (say, a query only of negations already excluded by `base`).
 */
export function tagsMatching(expression: string, base: readonly string[]) {
  const { match, terms } = parseTagQuery(expression);
  const start = [...new Set(base.map(normalizeTag))];
  if (!match) return start;
  const extra = [...terms].filter((term) => !start.includes(term)).slice(0, 10);
  let best: string[] | null = null;
  for (let mask = 0; mask < 1 << extra.length; mask++) {
    const picked = extra.filter((_, index) => mask & (1 << index));
    if (best && picked.length >= best.length) continue;
    if (match(new Set([...start, ...picked]))) best = picked;
  }
  return [...start, ...(best ?? [])];
}
