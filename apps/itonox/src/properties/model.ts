import { createSignal } from "solid-js";
import { noteCreationDate, noteDateKey, type Note } from "../notes";
import { lastOpenedSignal } from "../timeTags";
import type {
  PropertyDefinition,
  PropertyOption,
  PropertyType,
  PropertyValue,
  Scalar,
  ScalarType,
} from "./types";

export const builtIns: PropertyDefinition[] = [
  {
    id: "tags",
    key: "tags",
    name: "Tags",
    type: "multi-select",
    icon: "Tag",
    builtIn: true,
    showOnCard: true,
  },
  ...["Created", "Modified", "Opened"].map(
    (name): PropertyDefinition => ({
      id: name.toLowerCase(),
      key: name.toLowerCase(),
      name: name === "Opened" ? "Last opened" : name,
      type: "automatic",
      icon: "Calendar",
      builtIn: true,
      // Cards show tags and Modified by default; the rest can be turned on.
      showOnCard: name === "Modified",
      hideWhenEmpty: true,
    }),
  ),
];

const [catalog, setCatalog] = createSignal(builtIns);
let current = builtIns;

export function propertyDefinitions() {
  // Solid batches signal writes. Commands can create and assign in one tick.
  catalog();
  return current;
}

export function publishDefinitions(definitions: PropertyDefinition[]) {
  current = definitions;
  setCatalog(definitions);
}

export const isChoice = (def: PropertyDefinition) =>
  def.type === "select" || def.type === "multi-select";

export function readProperty(
  note: Note,
  def: PropertyDefinition,
): PropertyValue | undefined {
  switch (def.id) {
    case "created":
      return noteCreationDate(note);
    case "modified":
      return noteDateKey(note.updated);
    case "opened": {
      const opened = lastOpenedSignal()[note.id];
      return opened === undefined ? undefined : noteDateKey(opened);
    }
    case "tags":
      return note.properties ? note.properties.tags ?? [] : note.tags ?? [];
    default:
      return note.properties?.[def.id];
  }
}

export function propertyText(def: PropertyDefinition, value: PropertyValue): string {
  const values = Array.isArray(value) ? value : [value];
  return values
    .map((item) => def.options?.find((option) => option.id === item)?.name ?? String(item))
    .join(", ");
}

const scalars: ScalarType[] = ["text", "number", "date", "checkbox", "url"];
const types: PropertyType[] = [...scalars, "select", "multi-select", "array"];

export function propertyKey(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, "-");
}

export function validDefinition(def: PropertyDefinition, all: PropertyDefinition[]) {
  const name = propertyKey(def.name);
  const builtin = builtIns.find((item) => item.id === def.id);
  const legacy = def.id === "data:" + def.key;
  if (
    !name ||
    !def.id ||
    !def.key ||
    (!/^[^:&|!()"#,]+$/.test(name) && !(legacy && name === propertyKey(def.key)))
  )
    return false;
  if (builtin) return builtin.type === def.type && builtin.key === def.key;
  if (
    def.builtIn ||
    !types.includes(def.type) ||
    (def.type === "array" && !scalars.includes(def.itemType!))
  )
    return false;
  if (
    [name, def.key].some(
      (key) =>
        ((!legacy || key !== def.key) && /^(?:has|date)$|\.length$/i.test(key)) ||
        all.some(
          (item) =>
            item.id !== def.id && (item.key === key || propertyKey(item.name) === key),
        ),
    )
  )
    return false;
  const options = def.options ?? [];
  return (
    options.every((item) => item.id && item.name.trim()) &&
    new Set(options.map((item) => item.id)).size === options.length &&
    new Set(options.map((item) => item.name.trim().toLowerCase())).size === options.length
  );
}

export function loadDefinitions(raw: unknown): PropertyDefinition[] {
  if (raw === undefined) return builtIns;
  if (!Array.isArray(raw)) throw new Error("Invalid property definitions.");
  const byId = new Map(builtIns.map((item) => [item.id, item]));
  for (const def of raw as PropertyDefinition[]) {
    if (
      typeof def?.id !== "string" ||
      typeof def.key !== "string" ||
      typeof def.name !== "string" ||
      (!def.builtIn && !types.includes(def.type)) ||
      (def.type === "array" && !scalars.includes(def.itemType!)) ||
      (def.options !== undefined &&
        (!Array.isArray(def.options) ||
          !def.options.every(
            (item) => typeof item?.id === "string" && typeof item.name === "string",
          )))
    )
      throw new Error("Invalid property definition. Check properties.json.");
    const fixed = builtIns.find((item) => item.id === def.id);
    byId.set(
      def.id,
      fixed ? { ...fixed, ...def, builtIn: true, type: fixed.type, key: fixed.key } : def,
    );
  }
  return [...byId.values()];
}

function validScalar(type: ScalarType, value: Scalar) {
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "checkbox") return typeof value === "boolean";
  if (typeof value !== "string") return false;
  if (type === "date") {
    const date = new Date(value);
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(+date) &&
      date.toISOString().slice(0, 10) === value
    );
  }
  if (type === "url") {
    try {
      return ["https:", "http:"].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }
  return type === "text";
}

export function validValue(def: PropertyDefinition, value: PropertyValue | undefined) {
  if (def.type === "automatic") return false;
  if (value === undefined) return true;
  if (def.type === "array")
    return Array.isArray(value) && value.every((item) => validScalar(def.itemType!, item));
  const option = (item: Scalar) =>
    typeof item === "string" &&
    (def.id === "tags" ? !!item.trim() : !!def.options?.some((o) => o.id === item));
  if (def.type === "multi-select")
    return (
      Array.isArray(value) && value.every(option) && new Set(value).size === value.length
    );
  if (Array.isArray(value)) return false;
  return def.type === "select" ? option(value) : validScalar(def.type, value);
}

export function convertValue(
  from: PropertyDefinition,
  to: PropertyDefinition,
  value: PropertyValue,
) {
  if (from.type === to.type && from.itemType === to.itemType)
    return validValue(to, value) ? value : null;
  const items = Array.isArray(value) ? value : [value];
  const converted: Scalar[] = [];
  for (const item of items) {
    const text = propertyText(from, item);
    const type = to.type === "array" ? to.itemType : to.type;
    if (isChoice(to)) {
      const option = to.options?.find((o) => o.name.toLowerCase() === text.toLowerCase());
      if (!option) return null;
      converted.push(option.id);
    } else if (type === "number" && text.trim()) converted.push(Number(text));
    else if (type === "checkbox" && /^(true|false)$/i.test(text))
      converted.push(text.toLowerCase() === "true");
    else converted.push(text);
  }
  const multiple = to.type === "array" || to.type === "multi-select";
  if (!multiple && converted.length > 1) return null;
  const result = multiple ? converted : converted[0];
  return validValue(to, result) ? result : null;
}

export function optionTag(def: PropertyDefinition, option: PropertyOption) {
  return def.key + ":" + option.name;
}

export function projectTags(note: Note, definitions: PropertyDefinition[]): Note {
  const values = note.properties;
  if (!values) return note;
  const tags = Array.isArray(values.tags) ? values.tags.map(String) : [];
  for (const def of definitions) {
    if (def.builtIn || !isChoice(def)) continue;
    const value = values[def.id];
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      const option = def.options?.find((o) => o.id === item);
      if (option) tags.push(optionTag(def, option));
    }
  }
  return { ...note, tags };
}

export function withProperty(note: Note, id: string, value: PropertyValue | undefined) {
  const properties = { ...note.properties };
  if (value === undefined) delete properties[id];
  else properties[id] = Array.isArray(value) ? [...value] : value;
  return { ...note, properties };
}

export function storedNote(note: Note): Note {
  if (!note.properties) return note;
  const { tags: _projection, ...stored } = note;
  return stored;
}
