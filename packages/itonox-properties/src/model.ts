import { createSignal, type Accessor, type Setter } from "solid-js";
import { noteCreationDate, noteDateKey, type Note } from "@itonox/notes";
import { lastOpenedSignal } from "@itonox/properties/timeTags";
import type {
  PropertyDefinition,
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
    // A note always shows its tags row, so tags can be added in place.
    hideWhenEmpty: false,
  },
  {
    id: "path",
    key: "path",
    name: "Path",
    type: "text",
    icon: "Folder",
    builtIn: true,
    hideWhenEmpty: true,
  },
  // A note used as a starting point for "New note from template".
  {
    id: "template",
    key: "template",
    name: "Template",
    type: "checkbox",
    icon: "Book",
    builtIn: true,
    hideWhenEmpty: true,
  },
  // Notes marked read-only open without editing (OneNote view-mode pages).
  {
    id: "read-only",
    key: "read-only",
    name: "Read-only",
    type: "checkbox",
    icon: "Flag",
    builtIn: true,
    hideWhenEmpty: true,
  },
  // Written by the AI indexer; plain text the user can correct.
  ...[
    ["summary", "Summary"],
    ["description", "Description"],
    ["terms", "Search terms"],
  ].map(
    ([id, name]): PropertyDefinition => ({
      id,
      key: id,
      name,
      type: "text",
      icon: "Idea",
      builtIn: true,
      hideWhenEmpty: true,
    }),
  ),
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

type DerivedEntry = {
  def: PropertyDefinition;
  read: (note: Note) => PropertyValue | undefined;
};

/** Runtime-registered read-only properties, by id. Never persisted. */
const derived = new Map<string, DerivedEntry>();
/** The stored (persisted) catalog, as the store last published it. */
let stored = builtIns;
let current = builtIns;
const currentById = new Map(builtIns.map((def) => [def.id, def]));
let currentByName = indexNames(builtIns);

// Stable keys take priority over display names.
function indexNames(definitions: PropertyDefinition[]) {
  const names = new Map(definitions.map((def) => [propertyKey(def.name), def]));
  for (const def of definitions) names.set(propertyKey(def.key), def);
  return names;
}

export function resolveProperty(ref: string) {
  catalog();
  return currentById.get(ref.trim()) ?? currentByName.get(propertyKey(ref));
}

// Registries: the store and extensions register derived properties while
// running inside a component (e.g. createAppStore in <App>), hence ownedWrite.
// One signal per definition, so readers of a single property only rerun when
// that property changes; the list signal tracks the catalog as a whole.
const [catalog, setCatalog] = createSignal(builtIns, { ownedWrite: true });
type DefinitionSignal = [Accessor<PropertyDefinition | undefined>, Setter<PropertyDefinition | undefined>];
const signals = new Map<string, DefinitionSignal>();

function definitionSignal(id: string) {
  let signal = signals.get(id);
  if (!signal) {
    signal = createSignal<PropertyDefinition | undefined>(currentById.get(id), {
      ownedWrite: true,
    });
    signals.set(id, signal);
  }
  return signal;
}

/** Every property definition: stored ones, then derived ones. */
export function propertyDefinitions() {
  // Solid batches signal writes. Commands can create and assign in one tick.
  catalog();
  return current;
}

/** One property definition, tracking only that property. */
export function propertyDefinition(id: string): PropertyDefinition | undefined {
  definitionSignal(id)[0]();
  return currentById.get(id);
}

/** Keep custom fields and their saved queries intact when a new built-in
 * has the same name. Only the runtime field gets an alternate query key. */
export function publishDefinitions(definitions: PropertyDefinition[]) {
  stored = definitions;
  refreshCatalog();
}

function refreshCatalog() {
  const used = new Set(stored.flatMap(def => [def.key, propertyKey(def.name)]));
  const next = [...stored];
  for (const { def } of derived.values()) {
    if (stored.some(item => item.id === def.id)) continue;
    let { key, name } = def;
    while (used.has(key) || used.has(propertyKey(name))) {
      key = "system-" + key;
      name = "System " + name;
    }
    used.add(key);
    used.add(propertyKey(name));
    next.push(key === def.key ? def : { ...def, key, name });
  }
  // Keep the previous object for unchanged definitions, so only real changes notify.
  const nextById = new Map<string, PropertyDefinition>();
  for (const [index, def] of next.entries()) {
    const previous = currentById.get(def.id);
    if (previous && sameDefinition(previous, def)) next[index] = previous;
    nextById.set(def.id, next[index]);
  }
  const changed = [...new Set([...currentById.keys(), ...nextById.keys()])].filter(
    (id) => currentById.get(id) !== nextById.get(id),
  );
  if (next.length === current.length && next.every((def, i) => def === current[i])) return;
  current = next;
  currentByName = indexNames(next);
  currentById.clear();
  for (const [id, def] of nextById) currentById.set(id, def);
  for (const id of changed) signals.get(id)?.[1](() => currentById.get(id));
  setCatalog(current);
}

function sameDefinition(a: PropertyDefinition, b: PropertyDefinition) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** A runtime-registered derived property. Stored definitions never carry a source. */
export const isDerivedProperty = (def: PropertyDefinition) => def.source !== undefined;

/** Properties whose values the app sets: automatic dates and derived ones. */
export const isReadOnlyProperty = (def: PropertyDefinition) =>
  def.type === "automatic" || isDerivedProperty(def);

/**
 * Registers a read-only property whose value `read` derives from a note. It
 * behaves like any typed property in queries, grouping, badges and the
 * Properties panel, but can't be set, converted, renamed or deleted, and
 * neither it nor its values are written to properties.json or notes.
 *
 * `def.type` must be a normal type (not "automatic"); `read` returns a value
 * of that type, or undefined. Values that don't fit the type read as empty.
 * Registering an id again replaces the earlier registration. Returns a
 * function that unregisters it (a no-op once replaced or already removed).
 */
export function registerDerivedProperty(
  def: PropertyDefinition,
  read: (note: Note) => PropertyValue | undefined,
): () => void {
  if (
    typeof def?.id !== "string" ||
    !def.id ||
    typeof def.key !== "string" ||
    !def.key ||
    typeof def.name !== "string" ||
    !def.name.trim() ||
    typeof read !== "function"
  )
    throw new Error("A derived property needs an id, key, name and reader.");
  if (!types.includes(def.type))
    throw new Error(`Derived property “${def.id}” needs a normal type, not ${def.type}.`);
  if (def.type === "array" && !scalars.includes(def.itemType!))
    throw new Error(`Derived array property “${def.id}” needs an item type.`);
  if (builtIns.some((item) => item.id === def.id || item.key === def.key))
    throw new Error(`“${def.id}” is a built-in property.`);
  const clash = [...derived.values()].find(
    (entry) => entry.def.id !== def.id && entry.def.key === def.key,
  );
  if (clash) throw new Error(`Derived property key “${def.key}” is taken by “${clash.def.id}”.`);
  const entry: DerivedEntry = {
    def: {
      ...def,
      builtIn: true,
      name: def.name.trim(),
      source: def.source ?? "computed",
      ...(def.options && { options: def.options.map((option) => ({ ...option })) }),
    },
    read,
  };
  if (def.type !== "array") delete entry.def.itemType;
  derived.set(def.id, entry);
  refreshCatalog();
  return () => {
    if (derived.get(def.id) !== entry) return;
    derived.delete(def.id);
    refreshCatalog();
  };
}

function readDerived(entry: DerivedEntry, note: Note) {
  try {
    const value = entry.read(note);
    return value !== undefined && typedValue(entry.def, value) ? value : undefined;
  } catch (error) {
    console.error(`Couldn't read derived property “${entry.def.id}”.`, error);
    return undefined;
  }
}

export const isChoice = (def: PropertyDefinition) =>
  def.type === "select" || def.type === "multi-select";

export function readProperty(
  note: Note,
  def: PropertyDefinition,
): PropertyValue | undefined {
  const entry = derived.get(def.id);
  if (entry && isDerivedProperty(def)) return readDerived(entry, note);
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
      return readTags(note);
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
    isDerivedProperty(def) ||
    !types.includes(def.type) ||
    (def.type === "array" && !scalars.includes(def.itemType!))
  )
    return false;
  if (
    [name, def.key].some(
      (key) =>
        ((!legacy || key !== def.key) && /^(?:has|date)$|\.length$/i.test(key)) ||
        [...all, ...current.filter(isDerivedProperty)].some(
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
    // Derived properties are registered at runtime, never stored; drop stale copies.
    if (!fixed && (def.builtIn || def.source !== undefined)) continue;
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

/** Infer only types that can store the entire first write without conversion. */
export function inferPropertyType(
  value: unknown,
): { type: ScalarType | "array"; itemType?: ScalarType } | undefined {
  const items = Array.isArray(value) ? value : [value];
  let type: ScalarType;
  if (items.every((item) => typeof item === "string")) {
    if (items.length && items.every((item) => validScalar("date", item))) type = "date";
    else if (
      items.length &&
      items.every((item) => /^https?:\/\//i.test(item) && validScalar("url", item))
    )
      type = "url";
    else type = "text";
  } else if (items.every((item) => validScalar("number", item))) type = "number";
  else if (items.every((item) => validScalar("checkbox", item))) type = "checkbox";
  else return undefined;
  return Array.isArray(value) ? { type: "array", itemType: type } : { type };
}

/** Whether a value may be written to a property: never to read-only ones. */
export function validValue(def: PropertyDefinition, value: PropertyValue | undefined) {
  if (isReadOnlyProperty(def)) return false;
  return value === undefined || typedValue(def, value);
}

/** Whether a value fits a property's type (and its options). */
function typedValue(def: PropertyDefinition, value: PropertyValue) {
  if (def.type === "automatic") return false;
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

/** Tags is the built-in multi-select. Choice properties never appear here. */
export function readTags(note: Note): string[] {
  const tags = note.properties?.tags;
  return Array.isArray(tags) ? tags as string[] : [];
}

/** Whether a note's tags include `tag`, ignoring case. */
export function hasTag(note: Note | undefined, tag: string) {
  const key = tag.toLowerCase();
  return !!note && readTags(note).some((item) => item.toLowerCase() === key);
}

export function withTags(note: Note, tags: readonly string[]): Note {
  if (!tags.length && !note.properties?.tags) return note;
  return withProperty(note, "tags", tags.length ? [...tags] : undefined);
}

export function withProperty(note: Note, id: string, value: PropertyValue | undefined) {
  const properties = { ...note.properties };
  if (value === undefined) delete properties[id];
  else properties[id] = Array.isArray(value) ? [...value] : value;
  return { ...note, properties };
}

/**
 * The folders a note sits in for tree queries: its Path property split at
 * "/", segments trimmed and empty ones dropped.
 */
export function pathSegments(note: Note): string[] {
  const value = readProperty(note, resolveProperty("path") ?? builtIns.find(({ id }) => id === "path")!);
  return typeof value === "string"
    ? value.split("/").map((part) => part.trim()).filter(Boolean)
    : [];
}
