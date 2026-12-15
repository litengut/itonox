import {
  CalendarDays,
  CircleDot,
  Clock,
  Hash,
  Link,
  List,
  ListChecks,
  SquareCheck,
  Type,
} from "lucide";
import type { IconNode } from "@itonox/ui/Icon";
import { tagIcons } from "@itonox/properties/sidebarModel";
import type { Note } from "@itonox/notes";
import { isReadOnlyProperty, propertyText, readProperty } from "./model";
import type { PropertyDefinition, PropertyOption, PropertyType, ScalarType } from "./types";

/*
 * Pure helpers for the Properties settings: type labels and icons, which
 * conversions the editor offers, and list filtering. The store still has the
 * last word: `saveProperty` rejects a conversion it can't apply.
 */

export const scalarTypes: readonly ScalarType[] = [
  "text",
  "number",
  "date",
  "checkbox",
  "url",
];

/** Types a new custom property can start as (automatic is built-in only). */
export const creatableTypes: readonly PropertyType[] = [
  "text",
  "number",
  "date",
  "checkbox",
  "url",
  "select",
  "multi-select",
  "array",
];

export const typeLabel: Record<PropertyType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  checkbox: "Checkbox",
  url: "URL",
  select: "Select",
  "multi-select": "Multi-select",
  array: "Array",
  automatic: "Automatic",
};

export const typeHint: Record<PropertyType, string> = {
  text: "Free text",
  number: "A number",
  date: "A calendar date",
  checkbox: "Yes or no",
  url: "A web link",
  select: "One option from a list",
  "multi-select": "Several options from a list",
  array: "A list of values",
  automatic: "Set by the app",
};

export const typeIcon: Record<PropertyType, IconNode> = {
  text: Type,
  number: Hash,
  date: CalendarDays,
  checkbox: SquareCheck,
  url: Link,
  select: CircleDot,
  "multi-select": ListChecks,
  array: List,
  automatic: Clock,
};

/** A property's own icon, or its type's. */
export function propertyIcon(def: PropertyDefinition): IconNode {
  return def.icon ? tagIcons[def.icon] : typeIcon[def.type];
}

/** "Text", or "Array of numbers" for arrays. */
export function describeType(type: PropertyType, itemType?: ScalarType): string {
  if (type !== "array") return typeLabel[type];
  return `Array of ${pluralType[itemType ?? "text"]}`;
}

const pluralType: Record<ScalarType, string> = {
  text: "text",
  number: "numbers",
  date: "dates",
  checkbox: "checkboxes",
  url: "URLs",
};

/** A conversion target: a type, plus the item type for lists. */
export type TypeChoice = { type: PropertyType; itemType?: ScalarType };

/** What a new property can be created as, arrays split by item type. */
export const createChoices: readonly TypeChoice[] = [
  ...creatableTypes.filter((type) => type !== "array").map((type) => ({ type })),
  ...scalarTypes.map((itemType) => ({ type: "array" as const, itemType })),
];

export function choiceKey(choice: TypeChoice): string {
  return choice.type === "array" ? `array:${choice.itemType ?? "text"}` : choice.type;
}

export function parseChoiceKey(key: string): TypeChoice {
  if (key.startsWith("array:"))
    return { type: "array", itemType: key.slice(6) as ScalarType };
  return { type: key as PropertyType };
}

/**
 * Types a property can be converted to, the current one first. Values carry
 * over where they can:
 * - any single value reads as text, and text can be parsed back into any
 *   scalar type (values that do not parse block conversion);
 * - single values become options of a select (and back to text);
 * - select ↔ multi-select, and a single value ↔ a list of the same kind;
 * - a multi-select or list can be flattened to a list of text.
 * Built-in, automatic and derived properties never convert.
 */
export function compatibleTypes(def: PropertyDefinition): TypeChoice[] {
  const current: TypeChoice = { type: def.type, itemType: def.itemType };
  if (def.builtIn || isReadOnlyProperty(def)) return [current];
  const out: TypeChoice[] = [current];
  const add = (choice: TypeChoice) => {
    if (!out.some((item) => choiceKey(item) === choiceKey(choice))) out.push(choice);
  };
  switch (def.type) {
    case "text":
      for (const type of scalarTypes) add({ type });
      add({ type: "select" });
      add({ type: "multi-select" });
      add({ type: "array", itemType: "text" });
      break;
    case "number":
    case "date":
    case "checkbox":
    case "url":
      add({ type: "text" });
      if (def.type !== "checkbox") add({ type: "select" });
      add({ type: "array", itemType: def.type });
      break;
    case "select":
      add({ type: "multi-select" });
      add({ type: "text" });
      add({ type: "array", itemType: "text" });
      break;
    case "multi-select":
      add({ type: "select" });
      add({ type: "array", itemType: "text" });
      break;
    case "array": {
      const item = def.itemType ?? "text";
      add({ type: item });
      if (item !== "text") add({ type: "array", itemType: "text" });
      if (item === "text") {
        for (const other of scalarTypes) add({ type: "array", itemType: other });
        add({ type: "multi-select" });
      }
      break;
    }
  }
  return out;
}

/**
 * Options for converting a property to a select: its current options plus
 * one per distinct value notes hold (case-insensitive), so every value has an
 * option to land on.
 */
export function optionsForValues(
  def: PropertyDefinition,
  notes: readonly Note[],
  newId: () => string = () => crypto.randomUUID(),
): PropertyOption[] {
  const options = [...(def.options ?? [])];
  const known = new Set(options.map((option) => option.name.trim().toLowerCase()));
  for (const note of notes) {
    const value = readProperty(note, def);
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      const name = propertyText(def, item).trim();
      if (!name || known.has(name.toLowerCase())) continue;
      known.add(name.toLowerCase());
      options.push({ id: newId(), name });
    }
  }
  return options;
}

/** Built-ins first (Tags, then the automatic dates), then custom by name. */
export function sortDefinitions(defs: readonly PropertyDefinition[]): PropertyDefinition[] {
  const builtInOrder = ["tags", "created", "modified", "opened"];
  const rank = (def: PropertyDefinition) => {
    if (!def.builtIn) return builtInOrder.length;
    const index = builtInOrder.indexOf(def.id);
    return index < 0 ? builtInOrder.length - 1 : index;
  };
  return [...defs].sort(
    (a, b) => rank(a) - rank(b) || (a.builtIn ? 0 : a.name.localeCompare(b.name)),
  );
}

/** Case-insensitive match on name, key, type and option names. */
export function matchesQuery(def: PropertyDefinition, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = [
    def.name,
    def.key,
    describeType(def.type, def.itemType),
    ...(def.options ?? []).map((option) => option.name),
  ]
    .join(" ")
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}
