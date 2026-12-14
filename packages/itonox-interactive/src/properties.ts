import { createEffect, createRoot, untrack } from "solid-js";
import type { Note } from "@itonox/notes";
import {
  isChoice,
  propertyDefinitions,
  readProperty,
  validValue,
  withProperty,
} from "@itonox/tags/properties/model";
import type {
  PropertyDefinition,
  PropertyType,
  PropertyValue,
  Scalar,
  ScalarType,
} from "@itonox/tags/properties/types";

/**
 * Properties: a note's data and reactive variables. `{{rating}}` in Markdown
 * and `properties.rating` / `setProperty("rating", 4)` in `solid` blocks all
 * go through `PropertySource`, backed by the library's typed property system
 * (`@itonox/tags/properties`), plus the note's title.
 *
 * Properties are referenced by their key (the stable query name, like
 * `rating` or `due-date`) or display name; internally everything resolves to
 * the definition's ID, so renaming a property keeps references working as
 * long as its key is used.
 */

export type PropertyDef = {
  /** Stable ID. References resolve through it, so renaming keeps them working. */
  id: string;
  /** The name written in `{{name}}` and `properties.name`: the property's key. */
  name: string;
  /** The display name, as the Properties panel shows it. */
  label: string;
  type: PropertyType | "title";
  description: string;
  builtin: boolean;
  readOnly: boolean;
};

export interface PropertySource {
  /** Every property in the library, for autocomplete. */
  list(): PropertyDef[];
  /** A property by key, display name or ID. */
  resolve(ref: string): PropertyDef | undefined;
  /** Current value of a property, by ID. Reactive inside Solid scopes. */
  get(id: string): unknown;
  /** All values by key: what `properties` holds in a block. */
  values(): Record<string, unknown>;
  /** Calls `listener` after any value changes. Returns an unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Changes a property (`setProperty` in blocks). `null` clears it. */
  set(id: string, value: unknown): void;
}

const titleDef: PropertyDef = {
  id: "title",
  name: "title",
  label: "Title",
  type: "title",
  description: "The note's title",
  builtin: true,
  readOnly: true,
};

function toDef(def: PropertyDefinition): PropertyDef {
  return {
    id: def.id,
    name: def.key,
    label: def.name,
    type: def.type,
    description:
      def.name +
      (def.type === "automatic" ? "" : ` · ${def.itemType ?? def.type}`),
    builtin: !!def.builtIn,
    readOnly: def.type === "automatic",
  };
}

/** Every property: the note title, then the library's definitions. Reactive. */
export function propertyList(): PropertyDef[] {
  return [titleDef, ...propertyDefinitions().map(toDef)];
}

function definition(id: string) {
  return propertyDefinitions().find((def) => def.id === id);
}

/** Choice values are stored as option IDs; blocks and Markdown see names. */
function display(def: PropertyDefinition, value: PropertyValue | undefined) {
  if (value === undefined || !isChoice(def) || def.id === "tags") return value;
  const name = (item: Scalar) =>
    def.options?.find((option) => option.id === item)?.name ?? item;
  return Array.isArray(value) ? value.map(name) : name(value);
}

/** The stored form of a value a block passes: option names become IDs. */
function stored(def: PropertyDefinition, value: unknown): unknown {
  if (!isChoice(def) || def.id === "tags") return value;
  const id = (item: unknown) =>
    def.options?.find(
      (option) =>
        option.id === item ||
        option.name.toLowerCase() === String(item).toLowerCase(),
    )?.id ?? item;
  return Array.isArray(value) ? value.map(id) : id(value);
}

/** A property's value on a note, by property ID, as blocks see it. */
export function readNoteProperty(note: Note | undefined, id: string) {
  if (!note) return undefined;
  if (id === "title") return note.title;
  const def = definition(id);
  return def ? display(def, readProperty(note, def)) : undefined;
}

/** Every property value of a note, by key. */
export function notePropertyValues(
  note: Note | undefined,
): Record<string, unknown> {
  if (!note) return {};
  const values: Record<string, unknown> = { title: note.title };
  for (const def of propertyDefinitions())
    values[def.key] = display(def, readProperty(note, def));
  return values;
}

export function formatPropertyValue(value: unknown, def?: PropertyDef): string {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value))
    return value.map((item) => formatPropertyValue(item)).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** `{{name}}` property references in Markdown. */
export const propertyReference = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;

export class PropertyWriteError extends Error {}

function resolveIn(list: readonly PropertyDef[], ref: string) {
  const name = ref.trim();
  const lower = name.toLowerCase();
  return (
    list.find((def) => def.id === name) ??
    list.find((def) => def.name.toLowerCase() === lower) ??
    list.find((def) => def.label.toLowerCase() === lower)
  );
}

const typeHint = (def: PropertyDefinition) =>
  def.type === "array"
    ? `a list of ${def.itemType ?? "values"}`
    : def.type === "select"
    ? `one of: ${def.options?.map((option) => option.name).join(", ")}`
    : def.type === "multi-select"
    ? `a list of: ${def.options?.map((option) => option.name).join(", ")}`
    : def.type === "checkbox"
    ? "true or false"
    : def.type === "date"
    ? 'a date like "2026-12-31"'
    : `a ${def.type}`;

/** Creates a library property (`AppStore.createProperty`). */
export type CreateProperty = (
  name: string,
  type: PropertyType,
  itemType?: ScalarType,
) => PropertyDefinition | null;

function scalarType(value: unknown): ScalarType | undefined {
  if (typeof value === "boolean") return "checkbox";
  if (typeof value === "number")
    return Number.isFinite(value) ? "number" : undefined;
  if (typeof value !== "string") return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(+new Date(value)))
    return "date";
  if (/^https?:\/\/\S+$/.test(value)) return "url";
  return "text";
}

/**
 * The type a new property gets from the first value a block writes to it:
 * `true` → checkbox, `4` → number, `"2026-12-31"` → date, a link → url,
 * other text → text, a list → a list of the first item's type.
 */
export function inferPropertyType(
  value: unknown,
): { type: PropertyType; itemType?: ScalarType } | undefined {
  if (!Array.isArray(value)) {
    const type = scalarType(value);
    return type && { type };
  }
  const itemType = value.length ? scalarType(value[0]) : "text";
  return itemType && { type: "array", itemType };
}

/**
 * A note's properties, read through `read` and written through `write`
 * (which applies an edit to the note). With `create`, writing a property the
 * library doesn't have yet adds it, typed from the value. Call inside a
 * reactive owner, or call `dispose` when done.
 */
export function createNotePropertySource(
  read: () => Note | undefined,
  write?: (edit: (note: Note) => Note) => void,
  create?: CreateProperty,
) {
  const listeners = new Set<() => void>();
  const dispose = createRoot((dispose) => {
    let first = true;
    createEffect(
      () => JSON.stringify(notePropertyValues(read())),
      () => {
        if (first) {
          first = false;
          return;
        }
        for (const listener of [...listeners]) listener();
      },
    );
    return dispose;
  });
  const source: PropertySource & { dispose: () => void } = {
    list: propertyList,
    resolve: (ref) => resolveIn(propertyList(), ref),
    get: (id) => readNoteProperty(read(), id),
    values: () => notePropertyValues(read()),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(ref, value) {
      const found = resolveIn(propertyList(), ref) ?? added(ref, value);
      if (!found) return;
      const def = definition(found.id);
      if (!def || found.readOnly)
        throw new PropertyWriteError(
          `${found.label} can't be changed from a block.`,
        );
      if (!write) throw new PropertyWriteError("This note can't be changed.");
      const next =
        value === null || value === undefined || value === ""
          ? undefined
          : (stored(def, value) as PropertyValue);
      if (!validValue(def, next))
        throw new PropertyWriteError(
          `${def.name} takes ${typeHint(def)}, not ${JSON.stringify(value)}.`,
        );
      write((note) => withProperty(note, def.id, next));
    },
    dispose,
  };

  /**
   * Adds a missing property to the library so a block can write it; nothing
   * to add when the block clears it.
   */
  function added(ref: string, value: unknown): PropertyDef | undefined {
    if (value === null || value === undefined || value === "") return;
    const missing = () =>
      new PropertyWriteError(
        `There's no property named ${ref}. Add it under Settings → Properties, or from the note's Properties panel.`,
      );
    if (!create || !write) throw missing();
    const inferred = inferPropertyType(value);
    if (!inferred)
      throw new PropertyWriteError(
        `Can't add a property ${ref} for ${JSON.stringify(
          value,
        )}: use text, a number, true/false, a date like "2026-12-31", or a list of those.`,
      );
    const probe = {
      id: "",
      key: "",
      name: ref,
      ...inferred,
    } as PropertyDefinition;
    if (!validValue(probe, value as PropertyValue))
      throw new PropertyWriteError(
        `Can't add a property ${ref} for ${JSON.stringify(
          value,
        )}: a list's items must all be the same type.`,
      );
    const def = create(ref.trim(), inferred.type, inferred.itemType);
    if (!def) throw missing();
    return toDef(def);
  }

  return source;
}

/** Values of a source without tracking (for one-off reads outside Solid). */
export const readProperties = (source: PropertySource) =>
  untrack(() => source.values());
