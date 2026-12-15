import type { Note } from "@itonox/notes";
import { inTimeBucket, timeBuckets } from "./timeTags";
import {
  isChoice,
  isReadOnlyProperty,
  propertyDefinitions,
  propertyText,
  readProperty,
  validValue,
} from "@itonox/properties/model";
import type { PropertyDefinition, PropertyValue, Scalar } from "@itonox/properties/types";

export type PropertyOperator = "=" | "!=" | ">" | ">=" | "<" | "<=";

/**
 * A query term about a note property: `has:deadline`, `resources:empty`,
 * `authors.length:>2`, `priority:>3`, `project:alpha`.
 */
export type PropertyTerm =
  | { kind: "has"; def: PropertyDefinition }
  | { kind: "empty"; def: PropertyDefinition }
  | {
      kind: "length";
      def: PropertyDefinition;
      op: PropertyOperator;
      value: number;
    }
  | {
      kind: "compare";
      def: PropertyDefinition;
      op: PropertyOperator;
      value: string;
    };

export type PropertyReader = (
  note: Note,
  def: PropertyDefinition,
) => PropertyValue | undefined;

const slug = (value: string) => value.trim().toLowerCase().replace(/\s+/g, "-");

/** The property a query names by its key, display name or id, ignoring case. */
export function findProperty(definitions: readonly PropertyDefinition[], name: string) {
  const wanted = slug(name);
  if (!wanted) return undefined;
  return (
    definitions.find((def) => slug(def.key) === wanted) ??
    definitions.find((def) => slug(def.name) === wanted) ??
    definitions.find((def) => def.id === name)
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
  definitions: readonly PropertyDefinition[] = propertyDefinitions(),
): PropertyTerm | null {
  const term = unquote(text.trim());
  if (!term || term.startsWith("#")) return null;
  const has = /^has:(.+)$/is.exec(term);
  if (has) {
    const def = findProperty(definitions, unquote(has[1]!));
    if (def) return { kind: "has", def };
  }
  const parts = /^([^:<>=!]+?)(\.length)?:(.*)$/is.exec(term);
  if (!parts) return null;
  const def = findProperty(definitions, parts[1]!);
  if (!def) return null;
  const [, op = "=", rawValue = ""] = /^(>=|<=|!=|>|<|=)?(.*)$/s.exec(parts[3]!) ?? [];
  const value = unquote(rawValue.trim()).trim();
  if (!value) return null;
  const operator = op as PropertyOperator;
  if (parts[2]) {
    const length = Number(value);
    return Number.isFinite(length)
      ? { kind: "length", def, op: operator, value: length }
      : null;
  }
  if (value.toLowerCase() === "empty" && !parts[3]?.startsWith("=")) {
    if (operator === "=") return { kind: "empty", def };
    if (operator === "!=") return { kind: "has", def };
  }
  return { kind: "compare", def, op: operator, value };
}

const isEmptyScalar = (value: unknown) =>
  value === undefined || value === null || value === "";

function scalars(value: PropertyValue | undefined): Scalar[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).filter((item) => !isEmptyScalar(item));
}

const itemType = (def: PropertyDefinition) =>
  def.type === "array" ? def.itemType ?? "text" : def.type;
const isDateType = (def: PropertyDefinition) =>
  itemType(def) === "date" || def.type === "automatic";
const datePattern = /^\d{4}-\d{2}-\d{2}/;

function optionName(def: PropertyDefinition, id: Scalar) {
  return def.options?.find((option) => option.id === id)?.name ?? String(id);
}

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
  def: PropertyDefinition,
  actual: Scalar,
  op: PropertyOperator,
  wanted: string,
  now: number,
) {
  const target = Number(wanted);
  if (
    (itemType(def) === "number" || typeof actual === "number") &&
    wanted.trim() !== "" &&
    Number.isFinite(target)
  ) {
    const number = Number(actual);
    if (!Number.isFinite(number)) return false;
    return compareOrder(number - target, op);
  }
  const text = String(actual);
  if (isDateType(def) || (datePattern.test(text) && datePattern.test(wanted))) {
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
  read: PropertyReader = readProperty,
  now = Date.now(),
) {
  const { def } = term;
  const value = read(note, def);
  const items =
    def.type === "checkbox"
      ? scalars(value).filter((item) => item === true || item === "true")
      : scalars(value);
  if (term.kind === "has") return items.length > 0;
  if (term.kind === "empty") return items.length === 0;
  if (term.kind === "length") {
    const length = Array.isArray(value)
      ? value.filter((item) => !isEmptyScalar(item)).length
      : items.length;
    return compareOrder(length - term.value, term.op);
  }
  const wanted = term.value;
  if (def.type === "checkbox") {
    const lower = wanted.toLowerCase();
    if (!truthy.has(lower) && !falsy.has(lower)) return false;
    const equal = items.length > 0 === truthy.has(lower);
    return term.op === "!=" ? !equal : term.op === "=" ? equal : false;
  }
  const candidates = isChoice(def) ? items.map((id) => optionName(def, id)) : items;
  const matches = (item: Scalar, index: number) =>
    compareScalar(def, item, term.op === "!=" ? "=" : term.op, wanted, now) ||
    (isChoice(def) && (term.op === "=" || term.op === "!=") && items[index] === wanted);
  // `!=` means no item equals the value; the others need one item to match.
  return term.op === "!=" ? !candidates.some(matches) : candidates.some(matches);
}

/**
 * The value a new note needs to match a term: equality on an editable
 * property (`project:alpha` gives the option's id, `priority:3` gives 3).
 * Comparisons, presence checks and automatic or derived properties give none.
 */
export function termValue(term: PropertyTerm): PropertyValue | undefined {
  if (term.kind !== "compare" || term.op !== "=") return undefined;
  const { def, value } = term;
  if (def.builtIn || isReadOnlyProperty(def)) return undefined;
  const lower = value.toLowerCase();
  const type = itemType(def);
  let item: Scalar | undefined = value;
  if (isChoice(def))
    item = def.options?.find((option) => option.id === value || option.name.toLowerCase() === lower)?.id;
  else if (type === "number") item = Number(value);
  else if (type === "checkbox") item = truthy.has(lower) ? true : falsy.has(lower) ? false : undefined;
  if (item === undefined) return undefined;
  const result = def.type === "array" || def.type === "multi-select" ? [item] : item;
  return validValue(def, result) ? result : undefined;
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
  def: PropertyDefinition,
  read: PropertyReader = readProperty,
  text: (def: PropertyDefinition, value: PropertyValue) => string = propertyText,
): PropertyGroup[] {
  const groups = new Map<string, PropertyGroup>();
  const empty: Note[] = [];
  const many = def.type === "array" || def.type === "multi-select";
  const writable = !isReadOnlyProperty(def);
  for (const note of notes) {
    const value = read(note, def);
    let items = scalars(value);
    if (def.type === "checkbox")
      items = [items.some((item) => item === true || item === "true")];
    if (!items.length) {
      empty.push(note);
      continue;
    }
    const seen = new Set<string>();
    for (const item of items) {
      const day = isDateType(def) && datePattern.test(String(item));
      const key = day ? String(item).slice(0, 10) : String(item);
      if (seen.has(key)) continue;
      seen.add(key);
      let group = groups.get(key);
      if (!group) {
        const shown: Scalar = day ? key : item;
        const label = isChoice(def)
          ? optionName(def, item)
          : text(def, many ? [shown] : shown);
        group = {
          key,
          label: label || key,
          ...(writable && { initial: many ? [shown] : shown }),
          items: [],
        };
        groups.set(key, group);
      }
      group.items.push(note);
    }
  }
  const options = def.options?.map((option) => option.id) ?? [];
  const sorted = [...groups.values()].sort((a, b) => {
    if (isChoice(def)) {
      const order = options.indexOf(a.key) - options.indexOf(b.key);
      if (order) return order;
    }
    if (isDateType(def)) return b.key.localeCompare(a.key);
    return a.label.localeCompare(b.label, undefined, {
      sensitivity: "base",
      numeric: true,
    });
  });
  if (empty.length)
    sorted.push({ key: emptyGroupKey, label: `No ${def.name}`, items: empty });
  return sorted;
}
