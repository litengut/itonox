import type { AppStore } from "@itonox/core/register";
import { propertyDefinitions } from "@itonox/properties/model";
import { isBlockStateKey } from "../syncedState";

function localStatePrefix(id: string) {
  return `itonox-interactive:${id}:`;
}

export function readInteractiveLocalState(id: string): Record<string, unknown> {
  const entries: [string, unknown][] = [];
  const prefix = localStatePrefix(id);
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const value = localStorage.getItem(key);
      if (value !== null)
        entries.push([key.slice(prefix.length), JSON.parse(value)]);
    }
  } catch {}
  return Object.fromEntries(entries);
}

export function saveInteractiveLocalState(
  id: string,
  key: string,
  json: string,
) {
  try {
    localStorage.setItem(localStatePrefix(id) + key, json);
  } catch {}
}

/** Forgets a `solid` block's synced state (its properties) and local state. */
export function resetBlockState(
  app: AppStore,
  noteId: string,
  blockId: string,
) {
  const ids = new Set(
    propertyDefinitions()
      .filter((def) => isBlockStateKey(def.key, blockId))
      .map((def) => def.id),
  );
  app.update(noteId, (note) => {
    if (!note.properties || !Object.keys(note.properties).some((id) => ids.has(id)))
      return note;
    return {
      ...note,
      properties: Object.fromEntries(
        Object.entries(note.properties).filter(([id]) => !ids.has(id)),
      ),
    };
  });
  const prefix = localStatePrefix(`${noteId}#${blockId}`);
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch {}
}
