import { assembleNote, type Note } from "@itonox/core/notes";
import type { PropertyCatalog, PropertyValues } from "@itonox/core/properties";
import { queryPoints, type QueryOperator } from "./points";
import { matchPropertyTerm, termValue, type PropertyTerm } from "./query";
import { parseUnifiedQuery, type FilterNode } from "./unifiedQuery";

export function normalizeTag(tag: string) {
  return tag.toLowerCase();
}

export function tagQueryTerm(tag: string) {
  return /^[^\s&|!()"#]+$/.test(tag) ? tag : JSON.stringify(tag);
}

/** One query term: a plain tag (normalized), a property term, or a contributed operator. */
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

/** The contributed operator a term like `in:onenote` names, with its argument. */
export function parseOperator(term: string) {
  const colon = term.indexOf(":");
  if (colon <= 0) return null;
  const prefix = term.slice(0, colon).toLowerCase();
  const operator = queryPoints.operators.items().find((item) => item.prefix === prefix);
  return operator ? { operator, argument: term.slice(colon + 1) } : null;
}

function toEvaluator(node: FilterNode | null): Evaluate {
  if (!node) return () => true;
  switch (node.kind) {
    case "tag": {
      const atom: Atom = { tag: node.tag };
      return (test) => test(atom);
    }
    case "property": {
      const atom: Atom = { property: node.term };
      return (test) => test(atom);
    }
    case "operator": {
      const atom: Atom = {
        operator: { operator: node.operator, argument: node.argument },
      };
      return (test) => test(atom);
    }
    case "not": {
      const child = toEvaluator(node.child);
      return (test) => !child(test);
    }
    case "and": {
      const children = node.children.map(toEvaluator);
      return (test) => children.every((fn) => fn(test));
    }
    case "or": {
      const children = node.children.map(toEvaluator);
      return (test) => children.some((fn) => fn(test));
    }
  }
}

/**
 * Legacy-compatible wrapper over `parseUnifiedQuery(..., { legacy: true })`.
 * `match` takes a note's normalized plain tags and the note; `terms` are the
 * plain tags the query names.
 */
export function parseTagQuery(value: string, catalog: PropertyCatalog) {
  const parsed = parseUnifiedQuery(value, catalog, { legacy: true });
  if (!parsed.valid) {
    return {
      match: null,
      evaluate: null,
      atoms: [] as Atom[],
      terms: new Set<string>() as ReadonlySet<string>,
      error: parsed.diagnostics[0]?.message ?? "Invalid query.",
    };
  }
  const evaluate = toEvaluator(parsed.filter);
  const terms = new Set(
    parsed.atoms.flatMap(({ tag }) => (tag === undefined ? [] : [tag])),
  );
  const match = (tags: ReadonlySet<string>, note: Note) =>
    parsed.match(note, tags);
  return {
    match,
    evaluate,
    atoms: parsed.atoms,
    terms: terms as ReadonlySet<string>,
    error: null,
  };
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
  const value = termValue(atom.property, catalog);
  if (value === undefined) return values;
  const { property } = atom.property;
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
  base: { tags?: readonly string[]; properties?: PropertyValues; legacy?: boolean } = {},
): NewNoteValues {
  const start: NewNoteValues = {
    tags: [...new Set((base.tags ?? []).map(normalizeTag))],
    properties: { ...base.properties },
  };
  const parsed = parseUnifiedQuery(expression, catalog, { legacy: base.legacy ?? true });
  if (!parsed.valid) return start;
  const evaluate = toEvaluator(parsed.filter);
  const atoms = parsed.atoms;
  const seen = new Set<string>();
  const extra = atoms
    .filter((atom) => {
      if (atom.operator) return false;
      if (
        atom.property
          ? termValue(atom.property, catalog) === undefined
          : start.tags.includes(atom.tag)
      )
        return false;
      const key = atom.property
        ? JSON.stringify([atom.property.property.id, termValue(atom.property, catalog)])
        : atom.tag;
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
