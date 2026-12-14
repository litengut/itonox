import type { Note } from "@itonox/notes";
import {
  inferPropertyType,
  propertyKey,
  validDefinition,
  validValue,
} from "@itonox/properties/model";
import type {
  PropertyDefinition,
  PropertyValue,
} from "@itonox/properties/types";

/**
 * `itonox.useSyncedState(key, initial)` stores its value as a property of the
 * note named after the key (`<block>-<key>` inside a `solid` block, so blocks
 * keep their own state). Numbers, booleans and plain text are stored as they
 * are; anything else is JSON text behind a `json:` prefix, so any value
 * round-trips through a property.
 */

const jsonPrefix = "json:";

const blockPrefix = (blockId: string) => `${blockId.replace(/[^\w-]/g, "_")}-`;

/** The name of the property that holds a state key. */
export function stateProperty(key: string, blockId?: string) {
  let name = String(key)
    .trim()
    .replace(/[:&|!()"#,]/g, "-");
  if (!name || /^(?:has|date|title)$|\.length$/i.test(name)) name += "-state";
  return blockId === undefined
    ? name
    : blockPrefix(blockId) + name;
}

/** Whether a property key holds state of a `solid` block. */
export const isBlockStateKey = (key: string, blockId: string) =>
  key.startsWith(propertyKey(blockPrefix(blockId)));

/** The value to store: `existing` is the property's definition, if any. */
export function encodeState(
  value: unknown,
  existing?: PropertyDefinition,
): PropertyValue | undefined {
  if (value === undefined) return undefined;
  const raw =
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value)) ||
    (typeof value === "string" && value && !value.startsWith(jsonPrefix))
      ? value
      : undefined;
  if (
    raw !== undefined &&
    (existing
      ? validValue(existing, raw)
      : // New text properties only: dates and links would pin a stricter type.
        inferPropertyType(raw)?.type !== "date" &&
        inferPropertyType(raw)?.type !== "url")
  )
    return raw;
  return jsonPrefix + JSON.stringify(value);
}

export function decodeState(value: unknown): unknown {
  if (typeof value !== "string" || !value.startsWith(jsonPrefix)) return value;
  try {
    return JSON.parse(value.slice(jsonPrefix.length));
  } catch {
    return value;
  }
}

/**
 * Moves the legacy synced state (`state.json` of interactive notes and
 * `blocks` of Markdown notes) into properties, defining the properties it
 * needs. Null when there is nothing to move.
 */
export function migrateSyncedState(
  notes: readonly Note[],
  definitions: readonly PropertyDefinition[],
): { notes: Note[]; definitions: PropertyDefinition[] } | null {
  if (!notes.some((note) => note.interactive?.state || note.blocks))
    return null;
  const defs = [...definitions];
  const migrate = (
    properties: Record<string, PropertyValue>,
    values: Record<string, unknown>,
    blockId?: string,
  ) => {
    for (const [key, value] of Object.entries(values)) {
      const name = stateProperty(key, blockId);
      let def = defs.find(
        (item) =>
          item.key === propertyKey(name) || propertyKey(item.name) === propertyKey(name),
      );
      const stored = encodeState(value, def);
      if (stored === undefined) continue;
      if (!def) {
        const type = inferPropertyType(stored)!;
        def = {
          id: crypto.randomUUID(),
          key: propertyKey(name),
          name,
          type: type.type,
          hideWhenEmpty: true,
          showOnCard: false,
          ...(type.itemType && { itemType: type.itemType }),
        };
        if (!validDefinition(def, defs)) def = undefined;
        else defs.push(def);
      }
      if (def && validValue(def, stored)) properties[def.id] = stored;
      else console.warn(`Could not move synced state "${key}" into a property.`);
    }
  };
  const next = notes.map((note) => {
    if (!note.interactive?.state && !note.blocks) return note;
    const properties = { ...note.properties };
    if (note.interactive?.state) migrate(properties, note.interactive.state);
    for (const [blockId, values] of Object.entries(note.blocks ?? {}))
      migrate(properties, values, blockId);
    const { blocks: _blocks, ...rest } = note;
    const interactive = rest.interactive && {
      ...rest.interactive,
    };
    if (interactive) delete interactive.state;
    return {
      ...rest,
      ...(interactive && { interactive }),
      ...(Object.keys(properties).length && { properties }),
    } as Note;
  });
  return { notes: next, definitions: defs };
}
