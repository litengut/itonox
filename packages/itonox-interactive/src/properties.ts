import { sameProperty } from "./propertyValue";
import {
  createEffect,
  createRoot,
  createMemo,
  getObserver,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js";
import type { AppStore } from "@itonox/core/register";
import { isStatePropertyId, type Note } from "@itonox/notes";
import { stateDefinition } from "./syncedState";
import {
  inferPropertyType,
  isChoice,
  isReadOnlyProperty,
  propertyDefinition,
  propertyDefinitions,
  readProperty,
  resolveProperty,
  validValue,
  withProperty,
} from "@itonox/properties/model";
import type {
  PropertyDefinition,
  PropertyType,
  PropertyValue,
  Scalar,
  ScalarType,
} from "@itonox/properties/types";

/**
 * Properties: a note's data and reactive variables. `{{rating}}` in Markdown
 * and `properties.rating` / `setProperty("rating", 4)` in `solid` blocks all
 * go through `PropertySource`, backed by the library's typed property system
 * (`@itonox/properties/properties`), plus the note's title.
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

type Values = Record<string, unknown>;
type Listener = (values: Values, partial: boolean) => void;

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
  subscribe(listener: Listener): () => void;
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
    readOnly: isReadOnlyProperty(def),
  };
}

/** Every property: the note title, then the library's definitions. Reactive. */
export function propertyList(): PropertyDef[] {
  return [titleDef, ...propertyDefinitions().map(toDef)];
}

function resolve(ref: string) {
  if (ref.trim().toLowerCase() === "title") return titleDef;
  const def = resolveProperty(ref);
  return def && toDef(def);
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
  const def = propertyDefinition(id);
  return def ? display(def, readProperty(note, def)) : undefined;
}

/** Every property value of a note, by key. */
export function notePropertyValues(
  note: Note | undefined,
): Record<string, unknown> {
  if (!note) return {};
  const values: Record<string, unknown> = Object.create(null);
  values.title = note.title;
  for (const def of propertyDefinitions())
    values[def.key] = display(def, readProperty(note, def));
  return values;
}

export function formatPropertyValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value))
    return value.map((item) => formatPropertyValue(item)).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** `{{name}}` property references in Markdown. */
export const propertyReference = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;

export class PropertyWriteError extends Error {}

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

export { inferPropertyType };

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
  const listeners = new Set<Listener>();
  const { dispose, get, values } = createRoot((dispose) => {
    // Keep a single Solid dependency per field. Rebuild the graph only if
    // the library definitions change, disposing the old memos with their owner.
    const fields = createMemo(() => {
      const byId = new Map<string, Accessor<unknown>>();
      for (const id of ["title", ...propertyDefinitions().map((def) => def.id)])
        byId.set(
          id,
          createMemo(() => readNoteProperty(read(), id), {
            equals: sameProperty,
          }),
        );
      return byId;
    });
    function get(id: string): unknown {
      // Imperative callers may supply a plain, non-reactive note getter.
      if (!getObserver()) return readNoteProperty(read(), id);
      return fields().get(id)?.();
    }

    const values = createMemo(() => {
      const result: Values = Object.create(null);
      result.title = get("title");
      for (const def of propertyDefinitions()) result[def.key] = get(def.id);
      return result;
    });

    // Diff once per note, regardless of how many frames display it. A changed
    // set of keys needs a full replacement so removed properties disappear.
    let previous: Values | undefined;
    createEffect(values, (next) => {
      const before = previous;
      previous = next;
      if (!before || !listeners.size) return;
      const keys = Object.keys(next);
      const partial =
        keys.length === Object.keys(before).length &&
        keys.every((key) => Object.hasOwn(before, key));
      const changes: Values = partial ? Object.create(null) : next;
      if (partial) {
        for (const key of keys)
          if (!sameProperty(before[key], next[key])) changes[key] = next[key];
        if (!Object.keys(changes).length) return;
      }
      for (const listener of listeners) listener(changes, partial);
    });
    return { dispose, get, values };
  });
  const source: PropertySource & { dispose: () => void } = {
    list: propertyList,
    resolve,
    get,
    values: () => (getObserver() ? values() : notePropertyValues(read())),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(ref, value) {
      const found = resolve(ref) ?? added(ref, value);
      if (!found) return;
      const def = propertyDefinition(found.id);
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
    if (!read()) throw new PropertyWriteError("This note no longer exists.");
    const inferred = inferPropertyType(value);
    if (!inferred)
      throw new PropertyWriteError(
        `Can't add a property ${ref} for ${JSON.stringify(
          value,
        )}: use text, a number, true/false, a date like "2026-12-31", or a list of one type.`,
      );
    const def = create(ref.trim(), inferred.type, inferred.itemType);
    if (!def)
      throw new PropertyWriteError(
        `Couldn't create “${ref}”. Check the property name and whether the library is writable.`,
      );
    return toDef(def);
  }

  return source;
}

/** Values of a source without tracking (for one-off reads outside Solid). */
export const readProperties = (source: PropertySource) =>
  untrack(() => source.values());

/** The property source of note `id` in the app, disposed with the current owner. */
export function createAppNoteProperties(app: AppStore, id: string) {
  const properties = createNotePropertySource(
    () => app.notesById().get(id),
    (edit) =>
      app.update(id, (item) => ({ ...edit(item), updated: Date.now() })),
    // Synced state gets its fixed text definition, whatever the value looks like.
    (name, type, itemType) =>
      isStatePropertyId(name)
        ? app.createProperty(name, "text", undefined, stateDefinition(name))
        : app.createProperty(name, type, itemType),
  );
  onCleanup(properties.dispose);
  return properties;
}
