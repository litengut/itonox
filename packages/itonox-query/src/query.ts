import { noteDateKey, type Note } from "@itonox/core/notes";
import {
  optionsOf,
  type Property,
  type PropertyCatalog,
  type PropertyValue,
  type Scalar,
} from "@itonox/core/properties";
import { inTimeBucket, timeBuckets } from "./timeTags";
import { unquoteString } from "./when";

export type PropertyOperator = "=" | "!=" | ">" | ">=" | "<" | "<=";

/**
 * A query term about a note property: `has:deadline`, `resources:empty`,
 * `authors.length:>2`, `priority:>3`, `project:alpha`.
 */
export type PropertyTerm =
  | { kind: "has"; property: Property }
  | { kind: "empty"; property: Property }
  | {
      kind: "length";
      property: Property;
      op: PropertyOperator;
      value: number;
    }
  | {
      kind: "compare";
      property: Property;
      op: PropertyOperator;
      value: string;
    };

/** The property a query names by its key, display name or id, ignoring case. */
export function findProperty(catalog: PropertyCatalog, name: string) {
  return name.trim() ? catalog.resolve(name)?.property : undefined;
}

/**
 * Shared property matcher used by both prefix filtering and autocomplete:
 * - empty `prefix`: all registered properties
 * - exact match (`catalog.resolve`): `[exact]` when `exactOnly` is not disabled
 * - otherwise: properties whose key, name, or id starts with `prefix` (case-insensitive)
 */
export function matchingProperties(
  catalog: PropertyCatalog,
  prefix: string,
  options: { includeSubstring?: boolean } = {},
): Property[] {
  const needle = prefix.trim().toLowerCase();
  const all = catalog.all().map((entry) => entry.property);
  if (!needle) return all;
  const starts: Property[] = [];
  const contains: Property[] = [];
  for (const prop of all) {
    const key = prop.key.toLowerCase();
    const name = prop.name.toLowerCase();
    const id = prop.id.toLowerCase();
    if (key.startsWith(needle) || name.startsWith(needle) || id.startsWith(needle)) {
      starts.push(prop);
    } else if (
      options.includeSubstring &&
      (key.includes(needle) || name.includes(needle) || id.includes(needle))
    ) {
      contains.push(prop);
    }
  }
  return [...starts, ...contains];
}

export type ParsedPropertyTerms = {
  terms: PropertyTerm[];
  /** True when all matched properties must hold (`empty` / `!=`), false when any may hold. */
  all: boolean;
  /** True when the input was a prefix rather than an exact property name. */
  isPrefix: boolean;
};

/**
 * Parses a property query term into one or more regular `PropertyTerm`s.
 * Exact property names produce 1 term; prefixes (`has:`, `has:read-`, `read-:true`,
 * `read-:`, `prio:>3`) expand into regular terms for every matching property.
 */
export function parsePropertyTerms(
  text: string,
  catalog: PropertyCatalog,
): ParsedPropertyTerms | null {
  const term = unquoteString(text.trim());
  if (!term || term.startsWith("#")) return null;

  const has = /^has:(.*)$/is.exec(term);
  if (has) {
    const wanted = unquoteString(has[1]!).trim();
    const exact = wanted ? findProperty(catalog, wanted) : undefined;
    if (exact) return { terms: [{ kind: "has", property: exact }], all: false, isPrefix: false };
    const matches = matchingProperties(catalog, wanted);
    if (!matches.length) return null;
    return {
      terms: matches.map((property) => ({ kind: "has", property })),
      all: false,
      isPrefix: true,
    };
  }

  const parts = /^([^:<>=!]+?)(\.length)?:(.*)$/is.exec(term);
  if (!parts) return null;
  const rawName = parts[1]!;
  const exact = findProperty(catalog, rawName);
  const props = exact ? [exact] : matchingProperties(catalog, rawName);
  if (!props.length) return null;
  const isPrefix = !exact;

  const [, op = "=", rawValue = ""] = /^(>=|<=|!=|>|<|=)?(.*)$/s.exec(parts[3]!) ?? [];
  const value = unquoteString(rawValue.trim()).trim();
  const operator = op as PropertyOperator;

  // Open-ended `<prop>:` / `<propPrefix>:` matches notes that have any matching property.
  if (!value) {
    return {
      terms: props.map((property) => ({ kind: "has", property })),
      all: false,
      isPrefix: isPrefix || props.length > 1,
    };
  }

  if (parts[2]) {
    const length = Number(value);
    if (!Number.isFinite(length)) return null;
    return {
      terms: props.map((property) => ({ kind: "length", property, op: operator, value: length })),
      all: operator === "!=",
      isPrefix,
    };
  }

  if (value.toLowerCase() === "empty" && !parts[3]?.startsWith("=")) {
    if (operator === "=") {
      return {
        terms: props.map((property) => ({ kind: "empty", property })),
        all: true,
        isPrefix,
      };
    }
    if (operator === "!=") {
      return {
        terms: props.map((property) => ({ kind: "has", property })),
        all: false,
        isPrefix,
      };
    }
  }

  return {
    terms: props.map((property) => ({ kind: "compare", property, op: operator, value })),
    all: operator === "!=",
    isPrefix,
  };
}

/**
 * Parses one exact property term, or null when it names no known property.
 */
export function parsePropertyTerm(
  text: string,
  catalog: PropertyCatalog,
): PropertyTerm | null {
  const parsed = parsePropertyTerms(text, catalog);
  if (!parsed || parsed.isPrefix || parsed.terms.length !== 1) return null;
  // Preserve legacy behavior: bare `prop:` with no value returns null here.
  const colon = text.indexOf(":");
  if (colon > 0 && !text.slice(colon + 1).trim()) return null;
  return parsed.terms[0]!;
}

const isEmptyScalar = (value: unknown) =>
  value === undefined || value === null || value === "";

function scalars(value: PropertyValue | undefined): Scalar[] {
  if (value === undefined || value === null) return [];
  const items: PropertyValue[] = Array.isArray(value) ? value : [value];
  return items.filter(
    (item): item is Scalar =>
      (typeof item === "string" || typeof item === "number" || typeof item === "boolean") &&
      !isEmptyScalar(item),
  );
}

/** What a property's values are, looking through lists to their items. */
function kindOf(catalog: PropertyCatalog, property: Property) {
  const { type } = property;
  const is = (id: string) => catalog.isTypeOf(type, id);
  return {
    choice: is("select") || is("multi-select"),
    many: is("list") || is("set") || is("multi-select"),
    checkbox: is("checkbox"),
    // Moments (created, modified…) are compared by their day, like dates.
    datetime: is("datetime"),
    date:
      is("date") ||
      is("datetime") ||
      ((type.id === "list" || type.id === "set") && type.item === "date"),
    number:
      is("number") || ((type.id === "list" || type.id === "set") && type.item === "number"),
  };
}

/** A note's values of a property as scalars; moments read as their day. */
function readItems(catalog: PropertyCatalog, note: Note, property: Property): Scalar[] {
  const items = scalars(catalog.read(note, property.id));
  return kindOf(catalog, property).datetime
    ? items.map((item) => (typeof item === "number" ? noteDateKey(item) : item))
    : items;
}

const datePattern = /^\d{4}-\d{2}-\d{2}/;

const truthy = new Set(["true", "yes", "1", "checked", "on"]);
const falsy = new Set(["false", "no", "0", "unchecked", "off"]);

function compareOrder(order: number, op: PropertyOperator) {
  switch (op) {
    case "=":
      return order === 0;
    case "!=":
      return order !== 0;
    case ">":
      return order > 0;
    case ">=":
      return order >= 0;
    case "<":
      return order < 0;
    case "<=":
      return order <= 0;
  }
}

function compareScalar(
  kind: ReturnType<typeof kindOf>,
  actual: Scalar,
  op: PropertyOperator,
  wanted: string,
  now: number,
) {
  const target = Number(wanted);
  if (
    (kind.number || typeof actual === "number") &&
    wanted.trim() !== "" &&
    Number.isFinite(target)
  ) {
    const number = Number(actual);
    if (!Number.isFinite(number)) return false;
    return compareOrder(number - target, op);
  }
  const text = String(actual);
  if (kind.date || (datePattern.test(text) && datePattern.test(wanted))) {
    const bucket = wanted.toLowerCase();
    if ((timeBuckets as readonly string[]).includes(bucket) && (op === "=" || op === "!=")) {
      const time = Date.parse(text.length === 10 ? text + "T00:00:00" : text);
      return (
        Number.isFinite(time) &&
        inTimeBucket(time, bucket as (typeof timeBuckets)[number], now) === (op === "=")
      );
    }
    if (op === "=" && bucket && !datePattern.test(bucket)) {
      const prefixBuckets = timeBuckets.filter((b) => b.startsWith(bucket));
      if (prefixBuckets.length) {
        const time = Date.parse(text.length === 10 ? text + "T00:00:00" : text);
        return (
          Number.isFinite(time) &&
          prefixBuckets.some((b) => inTimeBucket(time, b, now))
        );
      }
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(wanted))
      return compareOrder(text.slice(0, 10).localeCompare(wanted), op);
    const a = Date.parse(text);
    const b = Date.parse(wanted);
    if (Number.isFinite(a) && Number.isFinite(b)) return compareOrder(a - b, op);
  }
  const order = text.localeCompare(wanted, undefined, {
    sensitivity: "base",
    numeric: true,
  });
  return compareOrder(order, op);
}

/** Whether a note matches a property term. Array values match when any item does. */
export function matchPropertyTerm(
  term: PropertyTerm,
  note: Note,
  catalog: PropertyCatalog,
  now = Date.now(),
): boolean {
  const { property } = term;
  const kind = kindOf(catalog, property);
  const value = catalog.read(note, property.id);
  const read = readItems(catalog, note, property);
  const items = kind.checkbox
    ? read.filter((item) => item === true || item === "true")
    : read;
  if (term.kind === "has") return items.length > 0;
  if (term.kind === "empty") return items.length === 0;
  if (term.kind === "length") {
    const length = Array.isArray(value)
      ? value.filter((item) => !isEmptyScalar(item)).length
      : items.length;
    return compareOrder(length - term.value, term.op);
  }
  const wanted = term.value;
  if (kind.checkbox) {
    const lower = wanted.toLowerCase();
    let wantTrue: boolean | undefined;
    if (truthy.has(lower)) wantTrue = true;
    else if (falsy.has(lower)) wantTrue = false;
    else if (term.op === "=" && lower) {
      if ("true".startsWith(lower)) wantTrue = true;
      else if ("false".startsWith(lower)) wantTrue = false;
    }
    if (wantTrue === undefined) return false;
    const equal = items.length > 0 === wantTrue;
    return term.op === "!=" ? !equal : term.op === "=" ? equal : false;
  }
  const candidates = kind.choice
    ? items.map((id) => catalog.toText(property.type, id))
    : items;
  if (kind.choice && term.op === "=" && wanted) {
    const opts = optionsOf(property.type);
    const lower = wanted.toLowerCase();
    const hasExact = opts.some(
      (o) => o.id === wanted || o.name.toLowerCase() === lower,
    );
    if (!hasExact) {
      const prefixOpts = opts.filter((o) => o.name.toLowerCase().startsWith(lower));
      if (prefixOpts.length) {
        const ids = new Set(prefixOpts.map((o) => o.id));
        const names = new Set(prefixOpts.map((o) => o.name.toLowerCase()));
        return items.some(
          (id, idx) => ids.has(String(id)) || names.has(String(candidates[idx]).toLowerCase()),
        );
      }
    }
  }
  const matches = (item: Scalar, index: number) =>
    compareScalar(kind, item, term.op === "!=" ? "=" : term.op, wanted, now) ||
    (kind.choice && (term.op === "=" || term.op === "!=") && items[index] === wanted);
  // `!=` means no item equals the value; the others need one item to match.
  return term.op === "!=" ? !candidates.some(matches) : candidates.some(matches);
}

/** Whether users can set the property's values (not derived, not owned by code). */
const writable = (catalog: PropertyCatalog, property: Property) =>
  property.access === "editable" && !catalog.get(property.id)?.read;

/**
 * The value a new note needs to match a term: equality on an editable
 * property (`project:alpha` gives the option's id, `priority:3` gives 3).
 * Comparisons, presence checks and read-only or derived properties give none.
 */
export function termValue(
  term: PropertyTerm,
  catalog: PropertyCatalog,
): PropertyValue | undefined {
  if (term.kind !== "compare" || term.op !== "=") return undefined;
  const { property, value } = term;
  if (property.owner !== "user" || !writable(catalog, property)) return undefined;
  const lower = value.toLowerCase();
  const kind = kindOf(catalog, property);
  let item: Scalar | undefined = value;
  if (kind.choice)
    item = optionsOf(property.type).find(
      (option) => option.id === value || option.name.toLowerCase() === lower,
    )?.id;
  else if (kind.number) item = Number(value);
  else if (kind.checkbox) item = truthy.has(lower) ? true : falsy.has(lower) ? false : undefined;
  if (item === undefined) return undefined;
  const result = kind.many ? [item] : item;
  return catalog.parse(property.type, result);
}

export type PropertyGroup = {
  /** Stable within the property: an option id, a day, or the value's text. */
  key: string;
  label: string;
  /** The value a new note in this group gets; none for read-only properties. */
  initial?: PropertyValue;
  items: Note[];
};

export const emptyGroupKey = "\u0000empty";

/**
 * Notes grouped by the values of one property. A note with several values
 * (multi-select, arrays, tags) is in each of their groups; notes without a
 * value come last in an "No <name>" group. Dates group by day.
 */
export function groupByProperty(
  notes: readonly Note[],
  property: Property,
  catalog: PropertyCatalog,
): PropertyGroup[] {
  const groups = new Map<string, PropertyGroup>();
  const empty: Note[] = [];
  const kind = kindOf(catalog, property);
  const settable = writable(catalog, property);
  for (const note of notes) {
    let items = readItems(catalog, note, property);
    if (kind.checkbox) items = [items.some((item) => item === true || item === "true")];
    if (!items.length) {
      empty.push(note);
      continue;
    }
    const seen = new Set<string>();
    for (const item of items) {
      const day = kind.date && datePattern.test(String(item));
      const key = day ? String(item).slice(0, 10) : String(item);
      if (seen.has(key)) continue;
      seen.add(key);
      let group = groups.get(key);
      if (!group) {
        const shown: Scalar = day ? key : item;
        const label = day
          ? key
          : catalog.toText(property.type, kind.many && !kind.choice ? [shown] : shown);
        group = {
          key,
          label: label || key,
          ...(settable && { initial: kind.many ? [shown] : shown }),
          items: [],
        };
        groups.set(key, group);
      }
      group.items.push(note);
    }
  }
  const options = optionsOf(property.type).map((option) => option.id);
  const sorted = [...groups.values()].sort((a, b) => {
    if (kind.choice) {
      const order = options.indexOf(a.key) - options.indexOf(b.key);
      if (order) return order;
    }
    if (kind.date) return b.key.localeCompare(a.key);
    return a.label.localeCompare(b.label, undefined, {
      sensitivity: "base",
      numeric: true,
    });
  });
  if (empty.length)
    sorted.push({ key: emptyGroupKey, label: `No ${property.name}`, items: empty });
  return sorted;
}
