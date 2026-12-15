import { isStatePropertyId, statePropertyPrefix } from "@itonox/interactive/types";
import { assembleNote, noteData, type Note } from "@itonox/core/notes";
import type { PropertyValue, SavedProperty } from "@itonox/core/properties";

/**
 * `itonox.useSyncedState(key, initial)` stores its value as a text property of
 * the note. The property's ID and key are both its name: `state/<key>`, or
 * `state/<block>/<key>` inside a `solid` block, with the key and block escaped
 * so distinct keys never share a property. A fixed ID means every device
 * defines the same property, so Git merges them instead of keeping two.
 *
 * Plain text is stored as it is; anything else is JSON behind a `json:`
 * prefix, so any value round-trips and the property's type never has to change.
 */

const jsonPrefix = "json:";

/** Escapes a key so the result is lowercase, without `/`, `-`, `.`, spaces or query operators. */
function escapePart(part: string) {
  let out = "";
  for (const char of String(part)) {
    if (/[a-z0-9_~]/.test(char)) out += char;
    else if (/[A-Z]/.test(char)) out += "^" + char.toLowerCase();
    else
      for (const byte of new TextEncoder().encode(char))
        out += "%" + byte.toString(16).padStart(2, "0");
  }
  return out;
}

function unescapePart(part: string) {
  const bytes: number[] = [];
  let out = "";
  const flush = () => {
    if (bytes.length) out += new TextDecoder().decode(new Uint8Array(bytes.splice(0)));
  };
  for (let i = 0; i < part.length; i++) {
    const char = part[i]!;
    if (char === "%") {
      bytes.push(parseInt(part.slice(i + 1, i + 3), 16));
      i += 2;
      continue;
    }
    flush();
    if (char === "^") out += part[++i]!.toUpperCase();
    else out += char;
  }
  flush();
  return out;
}

/** The name (also ID and key) of the property that holds a state key. */
export function stateProperty(key: string, blockId?: string) {
  return (
    statePropertyPrefix +
    (blockId === undefined ? "" : escapePart(blockId) + "/") +
    escapePart(key)
  );
}

/** The ID prefix of the properties holding a `solid` block's state. */
const blockStatePrefix = (blockId: string) =>
  statePropertyPrefix + escapePart(blockId) + "/";

/** Whether a property ID holds state of this `solid` block. */
export const isBlockStateId = (id: string, blockId: string) =>
  id.startsWith(blockStatePrefix(blockId));

/** The library definition of a state property. */
export function stateDefinition(name: string): SavedProperty {
  return {
    id: name,
    key: name,
    name,
    type: { id: "text" },
    access: "editable",
    owner: "user",
    hideWhenEmpty: true,
    showOnCard: false,
  };
}

/** The value to store: undefined clears the property. */
export function encodeState(value: unknown): PropertyValue | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value && !value.startsWith(jsonPrefix))
    return value;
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
 * The synced state a note's properties hold, by key: the interactive note's
 * own (without `blockId`) or one `solid` block's.
 */
export function readSyncedState(
  note: Note,
  blockId?: string,
): Record<string, unknown> {
  const prefix =
    blockId === undefined ? statePropertyPrefix : blockStatePrefix(blockId);
  const state: Record<string, unknown> = {};
  for (const [id, value] of Object.entries(note.properties ?? {})) {
    if (!id.startsWith(prefix)) continue;
    const rest = id.slice(prefix.length);
    if (rest.includes("/")) continue;
    state[unescapePart(rest)] = decodeState(value);
  }
  return state;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function legacyInteractive(note: Note): Record<string, unknown> | undefined {
  const data = noteData(note);
  return isRecord(data.interactive) ? data.interactive : undefined;
}

function legacyState(note: Note): Record<string, unknown> | undefined {
  const interactive = legacyInteractive(note);
  return interactive && isRecord(interactive.state) ? interactive.state : undefined;
}

function legacyBlocks(note: Note): Record<string, Record<string, unknown>> | undefined {
  const data = noteData(note);
  if (!isRecord(data.blocks)) return undefined;
  const result: Record<string, Record<string, unknown>> = {};
  for (const [blockId, values] of Object.entries(data.blocks)) {
    if (isRecord(values)) result[blockId] = values;
  }
  return Object.keys(result).length ? result : undefined;
}

/**
 * Moves the legacy synced state (`state.json` of interactive notes and
 * `blocks` of Markdown notes) into properties, defining the properties it
 * needs. A value already in its property is newer and wins. A value whose
 * property name is taken by another property stays where it is. Null when
 * nothing moved.
 */
export function migrateSyncedState(
  notes: readonly Note[],
  definitions: readonly SavedProperty[],
): { notes: Note[]; definitions: SavedProperty[] } | null {
  if (!notes.some((note) => legacyState(note) || legacyBlocks(note)))
    return null;
  const defs = [...definitions];
  let changed = false;
  /** Moves `values` into `properties`; returns the values that couldn't move. */
  const migrate = (
    properties: Record<string, PropertyValue>,
    values: Record<string, unknown>,
    blockId?: string,
  ) => {
    const left: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
      const name = stateProperty(key, blockId);
      let def = defs.find((item) => item.id === name);
      if (!def) {
        if (defs.some((item) => item.key === name || item.name.toLowerCase() === name)) {
          console.warn(`Could not move synced state "${key}": the property ${name} exists.`);
          left[key] = value;
          continue;
        }
        def = stateDefinition(name);
        defs.push(def);
      }
      changed = true;
      if (!isStatePropertyId(def.id) || properties[def.id] !== undefined) continue;
      const stored = encodeState(value);
      if (stored !== undefined) properties[def.id] = stored;
    }
    return Object.keys(left).length ? left : undefined;
  };
  const next = notes.map((note) => {
    const oldState = legacyState(note);
    const oldBlocks = legacyBlocks(note);
    if (!oldState && !oldBlocks) return note;
    const properties = { ...note.properties };
    const state = oldState ? migrate(properties, oldState) : undefined;
    const blocks: Record<string, Record<string, unknown>> = {};
    for (const [blockId, values] of Object.entries(oldBlocks ?? {})) {
      const left = migrate(properties, values, blockId);
      if (left) blocks[blockId] = left;
    }
    const { blocks: _blocks, ...restData } = noteData(note);
    const prevInteractive = legacyInteractive(note);
    const interactive = prevInteractive && { ...prevInteractive };
    if (interactive) {
      if (state) interactive.state = state;
      else delete interactive.state;
    }
    const nextData: Record<string, unknown> = {
      ...restData,
      ...(interactive && { interactive }),
      ...(Object.keys(blocks).length && { blocks }),
    };
    return assembleNote(note.id, properties, nextData);
  });
  return changed ? { notes: next, definitions: defs } : null;
}
