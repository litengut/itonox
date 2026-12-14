import type { AppStore } from "@itonox/core/register";
import type { Note } from "@itonox/notes";

const stateDelay = 1000;
/** state.json stays small: it syncs with Git like the rest of the note. */
export const maxStateBytes = 64 * 1024;
const encoder = new TextEncoder();

export function stateSize(json: string) {
  return json.length > maxStateBytes
    ? json.length
    : encoder.encode(json).byteLength;
}

/** JSON with sorted object keys, so equal values serialize the same. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value ?? null, (_, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : item,
  );
}

type Pending = {
  noteId: string;
  /** A `solid` block of a Markdown note; state.json of the note when unset. */
  blockId?: string;
  values: Map<string, unknown>;
  timer: ReturnType<typeof setTimeout>;
};

const pendingKey = (noteId: string, blockId?: string) =>
  blockId === undefined ? noteId : `${noteId}\0${blockId}`;

function withState(
  note: Note,
  blockId: string | undefined,
  values: Map<string, unknown>,
): Note {
  const current =
    blockId === undefined
      ? note.interactive?.state ?? {}
      : note.blocks?.[blockId] ?? {};
  if (blockId === undefined && !note.interactive) return note;
  const state = { ...current, ...Object.fromEntries(values) };
  if (canonicalJson(state) === canonicalJson(current)) return note;
  if (stateSize(canonicalJson(state)) > maxStateBytes) {
    console.warn(
      "Interactive note state is over 64 KB; keep large data in notes or assets.",
    );
    return note;
  }
  return blockId === undefined
    ? { ...note, interactive: { ...note.interactive!, state } }
    : { ...note, blocks: { ...note.blocks, [blockId]: state } };
}

const pendingByApp = new Map<AppStore, Map<string, Pending>>();

export function flushInteractiveState(app?: AppStore, onlyNoteId?: string) {
  const targets = app ? [app] : [...pendingByApp.keys()];
  for (const store of targets) {
    const pending = pendingByApp.get(store);
    if (!pending) continue;
    for (const [key, { noteId, blockId, timer, values }] of [...pending]) {
      if (onlyNoteId !== undefined && noteId !== onlyNoteId) continue;
      clearTimeout(timer);
      pending.delete(key);
      store.update(noteId, (note) => withState(note, blockId, values));
    }
    if (!pending.size) pendingByApp.delete(store);
  }
}

export function queueInteractiveState(
  app: AppStore,
  id: string,
  key: string,
  value: unknown,
  blockId?: string,
) {
  let pending = pendingByApp.get(app);
  if (!pending) pendingByApp.set(app, (pending = new Map()));
  const slot = pendingKey(id, blockId);
  const entry = pending.get(slot);
  const values = new Map(entry?.values);
  values.set(key, value);
  if (stateSize(canonicalJson(Object.fromEntries(values))) > maxStateBytes) {
    throw new Error("Interactive note state exceeds 64 KB.");
  }
  clearTimeout(entry?.timer);
  pending.set(slot, {
    noteId: id,
    ...(blockId !== undefined && { blockId }),
    values,
    timer: setTimeout(() => flushInteractiveState(app, id), stateDelay),
  });
}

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

/** Forgets a `solid` block's synced and local state. */
export function resetBlockState(
  app: AppStore,
  noteId: string,
  blockId: string,
) {
  const pending = pendingByApp.get(app);
  const entry = pending?.get(pendingKey(noteId, blockId));
  if (entry) {
    clearTimeout(entry.timer);
    pending!.delete(pendingKey(noteId, blockId));
  }
  app.update(noteId, (note) => {
    if (!note.blocks || !(blockId in note.blocks)) return note;
    const { [blockId]: _removed, ...blocks } = note.blocks;
    return { ...note, blocks };
  });
  const prefix = localStatePrefix(`${noteId}#${blockId}`);
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch {}
}
