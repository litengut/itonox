import { createEffect, createRoot, untrack } from "solid-js";
import type { Note } from "@itonox/notes";
import { readTags } from "@itonox/tags/properties/model";

/**
 * Properties: a note's data and reactive variables. `{{title}}` in Markdown
 * and `properties.title` in `solid` blocks both read them, and every use
 * updates when the value changes.
 *
 * Everything that reads or writes properties goes through `PropertySource`,
 * so the typed property system can replace the adapter below without
 * touching the editor or the block runtime.
 *
 * TODO(property-system): the typed property system (being built on main)
 * replaces `createNotePropertySource`. It brings custom and computed
 * properties (e.g. `today`), property defaults on templates, writes through
 * `set`, and stable property IDs for renames. Until it lands, only the
 * built-in note fields below exist and they are read-only here.
 */

export type PropertyDef = {
  /** Stable ID. References resolve through it, so renaming keeps them working. */
  id: string;
  /** The name written in `{{name}}` and `properties.name`. */
  name: string;
  type: "text" | "date" | "datetime" | "list";
  description: string;
  builtin: boolean;
  readOnly: boolean;
};

export interface PropertySource {
  /** Every property this note has, for autocomplete. */
  list(): PropertyDef[];
  /** A property by name or ID. */
  resolve(ref: string): PropertyDef | undefined;
  /** Current value of a property, by ID. Reactive inside Solid scopes. */
  get(id: string): unknown;
  /** All values by name: what `properties` holds in a block. */
  values(): Record<string, unknown>;
  /** Calls `listener` after any value changes. Returns an unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Changes a property (`setProperty` in blocks). */
  set(id: string, value: unknown): void;
}

export const builtinProperties: readonly PropertyDef[] = Object.freeze([
  {
    id: "title",
    name: "title",
    type: "text",
    description: "The note's title",
    builtin: true,
    readOnly: true,
  },
  {
    id: "created",
    name: "created",
    type: "date",
    description: "When the note was created",
    builtin: true,
    readOnly: true,
  },
  {
    id: "modified",
    name: "modified",
    type: "datetime",
    description: "When the note was last changed",
    builtin: true,
    readOnly: true,
  },
  {
    id: "tags",
    name: "tags",
    type: "list",
    description: "The note's tags",
    builtin: true,
    readOnly: true,
  },
]);

/** The built-in property values of a note, by property ID. */
export function notePropertyValues(
  note: Note | undefined,
): Record<string, unknown> {
  if (!note) return {};
  return {
    title: note.title,
    created:
      note.creationDate ?? new Date(note.updated).toISOString().slice(0, 10),
    modified: new Date(note.updated).toISOString(),
    tags: readTags(note),
  };
}

/** How a value reads inline in Markdown. */
export function formatPropertyValue(value: unknown, def?: PropertyDef): string {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value))
    return value.map((item) => formatPropertyValue(item)).join(", ");
  if (def?.type === "datetime" && typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime()))
      return date.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** `{{name}}` property references in Markdown. */
export const propertyReference = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;

export class PropertyWriteError extends Error {}

function resolveIn(list: readonly PropertyDef[], ref: string) {
  const name = ref.trim();
  return (
    list.find((def) => def.id === name) ??
    list.find((def) => def.name.toLowerCase() === name.toLowerCase())
  );
}

/**
 * The minimal property adapter: a note's built-in fields. Call inside a
 * reactive owner, or call `dispose` when done.
 */
export function createNotePropertySource(read: () => Note | undefined) {
  const listeners = new Set<() => void>();
  const dispose = createRoot((dispose) => {
    let first = true;
    createEffect(
      () => notePropertyValues(read()),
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
    list: () => [...builtinProperties],
    resolve: (ref) => resolveIn(builtinProperties, ref),
    get: (id) => notePropertyValues(read())[id],
    values() {
      const values = notePropertyValues(read());
      return Object.fromEntries(
        builtinProperties.map((def) => [def.name, values[def.id]]),
      );
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(id) {
      const def = resolveIn(builtinProperties, id);
      // TODO(property-system): write custom properties (and editable built-ins)
      // through the typed property system once it is on main.
      throw new PropertyWriteError(
        def
          ? `The ${def.name} property can't be changed from a block yet.`
          : `This note has no property named ${id}.`,
      );
    },
    dispose,
  };
  return source;
}

/** Values of a source without tracking (for one-off reads outside Solid). */
export const readProperties = (source: PropertySource) =>
  untrack(() => source.values());
