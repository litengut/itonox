import { assembleNote, type Note } from "@itonox/core/notes";
import type { PropertyCatalog, PropertyValues } from "@itonox/core/properties";
import { queryPoints, type QueryOperator } from "./points";
import {
  matchPropertyTerm,
  parsePropertyTerm,
  termValue,
  type PropertyTerm,
} from "./query";

export function normalizeTag(tag: string) {
  return tag.toLowerCase();
}

export function tagQueryTerm(tag: string) {
  return /^[^\s&|!()"#]+$/.test(tag) ? tag : JSON.stringify(tag);
}

/** One query term: a plain tag (normalized) or a property term. */
export type QueryAtom =
  | { tag: string; property?: undefined; operator?: undefined }
  | { tag?: undefined; property: PropertyTerm; operator?: undefined }
  | {
      tag?: undefined;
      property?: undefined;
      operator: { operator: QueryOperator; argument: string };
    };
type Atom = QueryAtom;
type Evaluate = (test: (atom: Atom) => boolean) => boolean;

const quoted = String.raw`"(?:[^"\\]|\\.)*"`;
// A term may end in a quoted value (`status:"in progress"`) and use `!=`.
const tokenPattern = new RegExp(
  String.raw`${quoted}|[&|!()]|#?[^\s&|!()"#]+(?:!=)?(?:${quoted}|[^\s&|!()"#]*)|\S`,
  "g",
);
const operatorPattern = /^[&|!()]$/;

/** The contributed operator a term like `in:onenote` names, with its argument. */
export function parseOperator(term: string) {
  const colon = term.indexOf(":");
  if (colon <= 0) return null;
  const prefix = term.slice(0, colon).toLowerCase();
  const operator = queryPoints.operators.items().find((item) => item.prefix === prefix);
  return operator ? { operator, argument: term.slice(colon + 1) } : null;
}

function parse(value: string, catalog: PropertyCatalog) {
  const tokens = value.match(tokenPattern) ?? [];
  const atoms: Atom[] = [];
  let index = 0;

  function take(token: string) {
    if (tokens[index] !== token) return false;
    index++;
    return true;
  }

  function atom(token: string): Atom {
    let text = token.replace(/^#/, "");
    const value = /^([^"]+)("(?:[^"\\]|\\.)*")$/.exec(token);
    if (token.startsWith('"') || value) {
      try {
        text = value ? value[1]! + JSON.parse(value[2]!) : JSON.parse(token);
      } catch {
        throw new Error("Enter a valid tag in double quotes.");
      }
    }
    // Operators (`in:onenote`) are matched before property terms.
    const operator = token.startsWith("#") ? null : parseOperator(text);
    if (operator) return { operator };
    const property = token.startsWith("#") ? null : parsePropertyTerm(text, catalog);
    if (!property) return { tag: normalizeTag(text) };
    // `tags:work` is the plain tag `work`.
    if (property.property.id === "tags" && property.kind === "compare" && property.op === "=")
      return { tag: normalizeTag(property.value) };
    return { property };
  }

  function operand(): Evaluate {
    if (take("!")) {
      const inner = operand();
      return (test) => !inner(test);
    }
    if (take("(")) {
      const inner = expression();
      if (!take(")")) throw new Error("Close the group with ).");
      return inner;
    }
    const token = tokens[index++];
    if (!token || token === "#" || operatorPattern.test(token)) {
      throw new Error("Enter a tag or a group in parentheses.");
    }
    const term = atom(token);
    atoms.push(term);
    return (test) => test(term);
  }

  function intersection(): Evaluate {
    const terms = [operand()];
    while (take("&")) terms.push(operand());
    return (test) => terms.every((term) => term(test));
  }

  function expression(): Evaluate {
    const terms = [intersection()];
    while (take("|")) terms.push(intersection());
    return (test) => terms.some((term) => term(test));
  }

  const evaluate: Evaluate = tokens.length ? expression() : () => true;
  if (index < tokens.length) throw new Error("Join tags with & or |.");
  return { evaluate, atoms };
}

/**
 * Parses a query of plain tags and property terms joined with `&`, `|`, `!`
 * and parentheses. `match` takes a note's normalized plain tags and the note;
 * `terms` are the plain tags the query names.
 */
export function parseTagQuery(value: string, catalog: PropertyCatalog) {
  try {
    const { evaluate, atoms } = parse(value, catalog);
    const terms = new Set(atoms.flatMap(({ tag }) => (tag === undefined ? [] : [tag])));
    const match = (tags: ReadonlySet<string>, note: Note) =>
      evaluate((atom) =>
        atom.operator
          ? atom.operator.operator.match(note, atom.operator.argument)
          : atom.property
            ? matchPropertyTerm(atom.property, note, catalog)
            : tags.has(atom.tag),
      );
    return { match, evaluate, atoms, terms: terms as ReadonlySet<string>, error: null };
  } catch (error) {
    return {
      match: null,
      evaluate: null,
      atoms: [] as Atom[],
      terms: new Set<string>() as ReadonlySet<string>,
      error:
        error instanceof RangeError
          ? "This query has too many nested groups."
          : error instanceof Error
            ? error.message
            : String(error),
    };
  }
}

/** Plain tags and property values for a new note. */
export type NewNoteValues = { tags: string[]; properties: PropertyValues };

function withAtom(catalog: PropertyCatalog) {
  return (values: NewNoteValues, atom: Atom): NewNoteValues => addAtom(values, atom, catalog);
}

function addAtom(values: NewNoteValues, atom: Atom, catalog: PropertyCatalog): NewNoteValues {
  // Operators and terms no value can satisfy add nothing to a new note.
  if (atom.operator) return values;
  if (!atom.property) return { ...values, tags: [...values.tags, atom.tag] };
  const { property } = atom.property;
  const value = termValue(atom.property, catalog);
  if (value === undefined) return values;
  const previous = values.properties[property.id];
  const merged =
    Array.isArray(value) && Array.isArray(previous)
      ? [...new Set([...previous, ...value])]
      : value;
  return { ...values, properties: { ...values.properties, [property.id]: merged } };
}

/**
 * What a new note needs to match `expression`: `base` plus the fewest query
 * terms that make it match. Plain tags become tags; equality terms on editable
 * properties (`project:alpha`, `priority:3`) become property values. Terms no
 * value can satisfy (`priority:>3`, `has:deadline`) are taken as met, or
 * failing that as unmet. Falls back to `base` when nothing matches.
 */
export function valuesMatching(
  expression: string,
  catalog: PropertyCatalog,
  base: { tags?: readonly string[]; properties?: PropertyValues } = {},
): NewNoteValues {
  const start: NewNoteValues = {
    tags: [...new Set((base.tags ?? []).map(normalizeTag))],
    properties: { ...base.properties },
  };
  const { evaluate, atoms } = parseTagQuery(expression, catalog);
  if (!evaluate) return start;
  const seen = new Set<string>();
  const extra = atoms
    .filter((atom) => {
      if (atom.operator) return false;
      if (atom.property ? termValue(atom.property, catalog) === undefined : start.tags.includes(atom.tag))
        return false;
      const key = atom.property ? JSON.stringify([atom.property.property.id, termValue(atom.property, catalog)]) : atom.tag;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10);
  // Automatic terms (`created:today`) are read off a blank new note.
  const now = Date.now();
  const blank = assembleNote("", { kind: "canvas", title: "", created: now, modified: now }, {});
  for (const assume of [true, false]) {
    let best: NewNoteValues | null = null;
    let size = Infinity;
    for (let mask = 0; mask < 1 << extra.length; mask++) {
      const picked = extra.filter((_, index) => mask & (1 << index));
      if (picked.length >= size) continue;
      const values = picked.reduce(withAtom(catalog), start);
      const tags = new Set(values.tags);
      const note = {
        ...blank,
        properties: { ...blank.properties, ...values.properties, tags: values.tags },
      };
      const ok = evaluate((atom) => {
        if (atom.operator) return assume;
        if (!atom.property) return tags.has(atom.tag);
        const met = matchPropertyTerm(atom.property, note, catalog);
        return termValue(atom.property, catalog) === undefined ? met || assume : met;
      });
      if (ok) {
        best = values;
        size = picked.length;
      }
    }
    if (best) return best;
  }
  return start;
}
