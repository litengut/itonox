import { statePropertyPrefix } from "@nox/interactive/types";
import type { Note } from "@nox/core/notes";
import type { PropertyValue, SavedProperty } from "@nox/core/properties";

/**
 * `nox.useSyncedState(key, initial)` stores its value as a text property of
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
