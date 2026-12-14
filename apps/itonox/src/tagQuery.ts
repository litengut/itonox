import { noteCreationDate, type Note } from "./notes";
import { propertyDefinitions } from "./properties/model";
import {
  matchPropertyTerm,
  parsePropertyTerm,
  termTag,
} from "./properties/query";
import type { PropertyDefinition } from "./properties/types";
import { timeTags } from "./timeTags";

export function normalizeTag(tag: string) {
  return tag.toLowerCase();
}

/** The automatic tag holding a note's creation date, like `created:2026-01-01`. */
export function creationDateTag(note: Note) {
  return `created:${noteCreationDate(note)}`;
}

/** Whether a tag is the automatic creation-date tag. */
export function isCreatedTag(tag: string) {
  return /^created:\d{4}-\d{2}-\d{2}$/.test(tag);
}

/** A note's own tags plus its automatic ones: creation date, modified and opened. */
export function noteTags(note: Note) {
  return [...(note.tags ?? []), creationDateTag(note), ...timeTags(note)];
}

export function tagQueryTerm(tag: string) {
  return /^[^\s&|!()"#]+$/.test(tag) ? tag : JSON.stringify(tag);
}

/**
 * Whether a note matches. `tags` are its normalized tags (own and automatic);
 * property terms like `priority:>3` also read `note` when it is given, and
 * are `assume` without one.
 */
type Match = (tags: ReadonlySet<string>, note?: Note, assume?: boolean) => boolean;
const quoted = String.raw`"(?:[^"\\]|\\.)*"`;
// A term may end in a quoted value (`status:"in progress"`) and use `!=`.
const tokenPattern = new RegExp(
  String.raw`${quoted}|[&|!()]|#?[^\s&|!()"#]+(?:!=)?(?:${quoted}|[^\s&|!()"#]*)|\S`,
  "g",
);
const operatorPattern = /^[&|!()]$/;

export function parseTagQuery(
  value: string,
  definitions: readonly PropertyDefinition[] = propertyDefinitions(),
) {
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
      return (tags, note, assume) => !match(tags, note, assume);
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
    const value = /^([^"]+)("(?:[^"\\]|\\.)*")$/.exec(token);
    if (token.startsWith('"') || value) {
      try {
        tag = value ? value[1]! + JSON.parse(value[2]!) : JSON.parse(token);
      } catch {
        throw new Error("Enter a valid tag in double quotes.");
      }
    }
    const normalized = normalizeTag(tag);
    const property = token.startsWith("#")
      ? null
      : parsePropertyTerm(tag, definitions);
    // Comparisons and checks like `has:` are never tags a new note gets.
    const needed = property ? termTag(property) : normalized;
    if (needed) named.add(needed);
    if (!property) return (tags) => tags.has(normalized);
    return (tags, note, assume = false) =>
      tags.has(normalized) ||
      (note
        ? matchPropertyTerm(property, note)
        : needed
          ? tags.has(needed)
          : assume);
  }

  function intersection(): Match {
    const terms = [operand()];
    while (take("&")) terms.push(operand());
    return (tags, note, assume) =>
      terms.every((match) => match(tags, note, assume));
  }

  function expression(): Match {
    const terms = [intersection()];
    while (take("|")) terms.push(intersection());
    return (tags, note, assume) =>
      terms.some((match) => match(tags, note, assume));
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
export function tagsMatching(
  expression: string,
  base: readonly string[],
  definitions?: readonly PropertyDefinition[],
) {
  const { match, terms } = parseTagQuery(expression, definitions);
  const start = [...new Set(base.map(normalizeTag))];
  if (!match) return start;
  const extra = [...terms].filter((term) => !start.includes(term)).slice(0, 10);
  // Property terms no tag can satisfy (`priority:>3`) are taken as met, or
  // failing that as unmet, so they don't block the tags the query names.
  for (const assume of [true, false]) {
    let best: string[] | null = null;
    for (let mask = 0; mask < 1 << extra.length; mask++) {
      const picked = extra.filter((_, index) => mask & (1 << index));
      if (best && picked.length >= best.length) continue;
      if (match(new Set([...start, ...picked]), undefined, assume)) best = picked;
    }
    if (best) return [...start, ...best];
  }
  return start;
}
