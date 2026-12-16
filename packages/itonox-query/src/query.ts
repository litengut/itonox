import { noteDateKey, type Note } from "@itonox/core/notes";
import {
  optionsOf,
  type Property,
  type PropertyCatalog,
  type PropertyValue,
  type Scalar,
} from "@itonox/core/properties";
import { inTimeBucket, timeBuckets } from "./timeTags";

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
    }
  | {
      kind: "prefix";
      prefix: string;
      properties: Property[];
      op: "has" | "empty" | "length" | "compare";
      compareOp?: PropertyOperator;
      value?: string | number;
    };

/** The property a query names by its key, display name or id, ignoring case. */
export function findProperty(catalog: PropertyCatalog, name: string) {
  return name.trim() ? catalog.resolve(name)?.property : undefined;
}

/** All registered properties whose key, display name, or id starts with `prefix` (case-insensitive). */
export function findPropertiesByPrefix(
  catalog: PropertyCatalog,
  prefix: string,
): Property[] {
  const needle = prefix.trim().toLowerCase();
  if (!needle) return [];
  return catalog
    .all()
    .map((entry) => entry.property)
    .filter(
      (prop) =>
        prop.key.toLowerCase().startsWith(needle) ||
        prop.name.toLowerCase().startsWith(needle) ||
        prop.id.toLowerCase().startsWith(needle),
    );
}

function unquote(value: string) {
  if (!/^".*"$/s.test(value)) return value;
  try {
    return String(JSON.parse(value));
  } catch {
    return value.slice(1, -1);
  }
}

/**
 * Parses one query term as a property term, or null when it names no known
 * property (it is then a plain tag, as before properties).
 */
export function parsePropertyTerm(
  text: string,
  catalog: PropertyCatalog,
): PropertyTerm | null {
  const term = unquote(text.trim());
  if (!term || term.startsWith("#")) return null;
  const has = /^has:(.+)$/is.exec(term);
  if (has) {
    const wanted = unquote(has[1]!).trim();
    const property = findProperty(catalog, wanted);
    if (property) return { kind: "has", property };
    const matches = findPropertiesByPrefix(catalog, wanted);
    if (matches.length) return { kind: "prefix", prefix: wanted, properties: matches, op: "has" };
  }
  const parts = /^([^:<>=!]+?)(\.length)?:(.*)$/is.exec(term);
  if (!parts) return null;
  const rawName = parts[1]!;
  const property = findProperty(catalog, rawName);
  const prefixMatches = property ? null : findPropertiesByPrefix(catalog, rawName);
  if (!property && !prefixMatches?.length) return null;
  const [, op = "=", rawValue = ""] = /^(>=|<=|!=|>|<|=)?(.*)$/s.exec(parts[3]!) ?? [];
  const value = unquote(rawValue.trim()).trim();
  if (!value) return null;
  const operator = op as PropertyOperator;
  if (parts[2]) {
    const length = Number(value);
    if (!Number.isFinite(length)) return null;
    return property
      ? { kind: "length", property, op: operator, value: length }
      : {
          kind: "prefix",
          prefix: rawName,
          properties: prefixMatches!,
          op: "length",
          compareOp: operator,
          value: length,
        };
  }
  if (value.toLowerCase() === "empty" && !parts[3]?.startsWith("=")) {
    if (operator === "=") {
      return property
        ? { kind: "empty", property }
        : { kind: "prefix", prefix: rawName, properties: prefixMatches!, op: "empty" };
    }
    if (operator === "!=") {
      return property
        ? { kind: "has", property }
        : { kind: "prefix", prefix: rawName, properties: prefixMatches!, op: "has" };
    }
  }
  return property
    ? { kind: "compare", property, op: operator, value }
    : {
        kind: "prefix",
        prefix: rawName,
        properties: prefixMatches!,
        op: "compare",
        compareOp: operator,
        value,
      };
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
    many: is("list") || is("multi-select"),
    checkbox: is("checkbox"),
    // Moments (created, modified…) are compared by their day, like dates.
    datetime: is("datetime"),
    date:
      is("date") ||
      is("datetime") ||
      (type.id === "list" && type.item === "date"),
    number: is("number") || (type.id === "list" && type.item === "number"),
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
  if (term.kind === "prefix") {
    if (term.op === "has") {
      if (
        term.properties.some((property) =>
          matchPropertyTerm({ kind: "has", property }, note, catalog, now),
        )
      ) {
        return true;
      }
      const lower = term.prefix.toLowerCase();
      for (const [key, raw] of Object.entries(note.properties ?? {})) {
        if (!key.toLowerCase().startsWith(lower)) continue;
        if (raw === undefined || raw === null || raw === "" || raw === false) continue;
        if (Array.isArray(raw) && raw.length === 0) continue;
        return true;
      }
      return false;
    }
    if (term.op === "empty") {
      return term.properties.every((property) =>
        matchPropertyTerm({ kind: "empty", property }, note, catalog, now),
      );
    }
    if (term.op === "length") {
      return term.properties.some((property) =>
        matchPropertyTerm(
          { kind: "length", property, op: term.compareOp ?? "=", value: Number(term.value ?? 0) },
          note,
          catalog,
          now,
        ),
      );
    }
    const compareOp = term.compareOp ?? "=";
    const value = String(term.value ?? "");
    const check = (property: Property) =>
      matchPropertyTerm({ kind: "compare", property, op: compareOp, value }, note, catalog, now);
    return compareOp === "!="
      ? term.properties.every(check)
      : term.properties.some(check);
  }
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
    if (!truthy.has(lower) && !falsy.has(lower)) return false;
    const equal = items.length > 0 === truthy.has(lower);
    return term.op === "!=" ? !equal : term.op === "=" ? equal : false;
  }
  const candidates = kind.choice
    ? items.map((id) => catalog.toText(property.type, id))
    : items;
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
