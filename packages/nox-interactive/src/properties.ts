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
import { useServices } from "@nox/core/extensions";
import {
  optionsOf,
  withProp,
  type Property,
  type PropertyCatalog,
  type PropertyType,
  type Json,
  type PropertyValue,
} from "@nox/core/properties";
import { isStatePropertyId } from "@nox/interactive/types";
import { noteTitle, type Note } from "@nox/core/notes";
import { validScalar, type ScalarKind } from "@nox/property-types/scalars";
import { stateDefinition } from "./syncedState";

/**
 * Properties: a note's data and reactive variables. `{{rating}}` in Markdown
 * and `properties.rating` / `setProperty("rating", 4)` in `solid` blocks all
 * go through `PropertySource`, backed by the library's typed property system
 * (`@nox/core/properties`), plus the note's title.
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
  /** The property's type id ("title" for the title). */
  type: string;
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

const isChoice = (property: Property) =>
  property.type.id === "select" || property.type.id === "multi-select";

function toDef(property: Property): PropertyDef {
  return {
    id: property.id,
    name: property.key,
    label: property.name,
    type: property.type.id,
    description: `${property.name} · ${property.type.id}`,
    builtin: property.owner !== "user",
    readOnly: property.access !== "editable",
  };
}

/** Every property: the note title, then the catalog's. Reactive. */
export function propertyList(catalog: PropertyCatalog): PropertyDef[] {
  return [
    titleDef,
    ...catalog
      .visible()
      .filter(({ property }) => property.id !== "title")
      .map(({ property }) => toDef(property)),
  ];
}

function resolve(catalog: PropertyCatalog, ref: string) {
  if (ref.trim().toLowerCase() === "title") return titleDef;
  const property = catalog.resolve(ref)?.property;
  return property && toDef(property);
}

/** Choice values are stored as option IDs; blocks and Markdown see names. */
function display(property: Property, value: PropertyValue | undefined) {
  if (value === undefined || !isChoice(property) || property.id === "tags") return value;
  const options = optionsOf(property.type);
  const name = (item: Json): Json =>
    typeof item === "object" && item !== null
      ? item
      : (options.find((option) => option.id === item)?.name ?? item);
  return Array.isArray(value) ? value.map(name) : name(value);
}

/** The stored form of a value a block passes: option names become IDs. */
function stored(property: Property, value: unknown): unknown {
  if (!isChoice(property) || property.id === "tags") return value;
  const options = optionsOf(property.type);
  const id = (item: unknown) =>
    options.find(
      (option) => option.id === item || option.name.toLowerCase() === String(item).toLowerCase(),
    )?.id ?? item;
  return Array.isArray(value) ? value.map(id) : id(value);
}

/** A property's value on a note, by property ID, as blocks see it. */
export function readNoteProperty(catalog: PropertyCatalog, note: Note | undefined, id: string) {
  if (!note) return undefined;
  if (id === "title") return noteTitle(note);
  const property = catalog.get(id)?.property;
  return property ? display(property, catalog.read(note, id)) : undefined;
}

/** Every property value of a note, by key. */
export function notePropertyValues(
  catalog: PropertyCatalog,
  note: Note | undefined,
): Record<string, unknown> {
  if (!note) return {};
  const values: Record<string, unknown> = Object.create(null);
  values.title = noteTitle(note);
  for (const { property } of catalog.visible())
    if (property.id !== "title") values[property.key] = display(property, catalog.read(note, property.id));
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

const typeHint = (property: Property) => {
  const names = optionsOf(property.type).map((option) => option.name).join(", ");
  switch (property.type.id) {
    case "list":
      return `a list of ${"item" in property.type ? property.type.item : "values"}s`;
    case "set":
      return `a list of distinct ${"item" in property.type ? property.type.item : "values"}s`;
    case "select":
      return `one of: ${names}`;
    case "multi-select":
      return `a list of: ${names}`;
    case "checkbox":
      return "true or false";
    case "date":
      return 'a date like "2026-12-31"';
    default:
      return `a ${property.type.id}`;
  }
};

const inferenceOrder: readonly ScalarKind[] = ["checkbox", "number", "date", "url", "text"];

/**
 * The type that fits a value a block writes to a property that doesn't exist
 * yet: one scalar type, or a list of one. Undefined when nothing fits all of it.
 */
export function inferPropertyType(value: unknown): PropertyType | undefined {
  const fits = (items: readonly unknown[]) =>
    inferenceOrder.find((kind) => items.every((item) => validScalar(kind, item)));
  if (Array.isArray(value)) {
    const item = value.length ? fits(value) : undefined;
    return item && { id: "list", item };
  }
  const kind = fits([value]);
  return kind && { id: kind };
}

/** Creates a library property (`PropertyActions.createProperty`). */
export type CreateProperty = (
  name: string,
  type: PropertyType,
  preset?: Pick<Property, "id" | "key" | "icon" | "showOnCard" | "hideWhenEmpty">,
) => Property | null;

/**
 * A note's properties, read through `read` and written through `write`
 * (which applies an edit to the note). With `create`, writing a property the
 * library doesn't have yet adds it, typed from the value. Call inside a
 * reactive owner, or call `dispose` when done.
 */
export function createNotePropertySource(
  catalog: PropertyCatalog,
  read: () => Note | undefined,
  write?: (edit: (note: Note) => Note) => void,
  create?: CreateProperty,
) {
  const listeners = new Set<Listener>();
  const { dispose, get, values } = createRoot((dispose) => {
    // Keep a single Solid dependency per field. Rebuild the graph only if
    // the catalog changes, disposing the old memos with their owner.
    const fields = createMemo(() => {
      const byId = new Map<string, Accessor<unknown>>();
      for (const id of ["title", ...catalog.visible().map(({ property }) => property.id)])
        byId.set(
          id,
          createMemo(() => readNoteProperty(catalog, read(), id), {
            equals: sameProperty,
          }),
        );
      return byId;
    });
    function get(id: string): unknown {
      // Imperative callers may supply a plain, non-reactive note getter.
      if (!getObserver()) return readNoteProperty(catalog, read(), id);
      return fields().get(id)?.();
    }

    const values = createMemo(() => {
      const result: Values = Object.create(null);
      result.title = get("title");
      for (const { property } of catalog.visible())
        if (property.id !== "title") result[property.key] = get(property.id);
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
    list: () => propertyList(catalog),
    resolve: (ref) => resolve(catalog, ref),
    get,
    values: () => (getObserver() ? values() : notePropertyValues(catalog, read())),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(ref, value) {
      const found = resolve(catalog, ref) ?? added(ref, value);
      if (!found) return;
      const def = catalog.get(found.id)?.property;
      if (!def || found.readOnly)
        throw new PropertyWriteError(
          `${found.label} can't be changed from a block.`,
        );
      if (!write) throw new PropertyWriteError("This note can't be changed.");
      const next =
        value === null || value === undefined || value === ""
          ? undefined
          : catalog.parse(def.type, stored(def, value));
      if (next === undefined && value !== null && value !== undefined && value !== "")
        throw new PropertyWriteError(
          `${def.name} takes ${typeHint(def)}, not ${JSON.stringify(value)}.`,
        );
      write((note) => withProp(note, def.id, next));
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
    const def = create(ref.trim(), inferred);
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
export function createAppNoteProperties(id: string) {
  const { notes, properties: catalog, propertyActions } = useServices();
  const properties = createNotePropertySource(
    catalog,
    () => notes.byId().get(id),
    (edit) =>
      notes.edit(id, (item) => withProp(edit(item), "modified", Date.now())),
    // Synced state gets its fixed text definition, whatever the value looks like.
    (name, type) =>
      isStatePropertyId(name)
        ? propertyActions.createProperty(name, { id: "text" }, stateDefinition(name))
        : propertyActions.createProperty(name, type),
  );
  onCleanup(properties.dispose);
  return properties;
}
