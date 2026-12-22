import type { NoteService } from "@nox/core/extensions";
import { isBlockStateId } from "../syncedState";

function localStatePrefix(id: string) {
  return `nox-interactive:${id}:`;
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
  notes: Pick<NoteService, "edit">,
  noteId: string,
  blockId: string,
) {
  notes.edit(noteId, (note) => {
    const ids = Object.keys(note.properties ?? {}).filter((id) =>
      isBlockStateId(id, blockId),
    );
    if (!ids.length) return note;
    const properties = { ...note.properties };
    for (const id of ids) delete properties[id];
    return { ...note, properties };
  });
  const prefix = localStatePrefix(`${noteId}#${blockId}`);
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch {}
}
