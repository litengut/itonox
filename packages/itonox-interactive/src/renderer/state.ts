import type { AppStore } from "@itonox/core/register";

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
  values: Map<string, unknown>;
  timer: ReturnType<typeof setTimeout>;
};

const pendingByApp = new Map<AppStore, Map<string, Pending>>();

export function flushInteractiveState(app?: AppStore, onlyNoteId?: string) {
  const targets = app ? [app] : [...pendingByApp.keys()];
  for (const store of targets) {
    const pending = pendingByApp.get(store);
    if (!pending) continue;
    for (const [id, { timer, values }] of [...pending]) {
      if (onlyNoteId !== undefined && id !== onlyNoteId) continue;
      clearTimeout(timer);
      pending.delete(id);
      store.update(id, (note) => {
        if (!note.interactive) return note;
        const current = note.interactive.state ?? {};
        const state = { ...current, ...Object.fromEntries(values) };
        if (canonicalJson(state) === canonicalJson(current)) return note;
        if (stateSize(canonicalJson(state)) > maxStateBytes) {
          console.warn(
            "Interactive note state is over 64 KB; keep large data in notes or assets.",
          );
          return note;
        }
        return { ...note, interactive: { ...note.interactive, state } };
      });
    }
    if (!pending.size) pendingByApp.delete(store);
  }
}

export function queueInteractiveState(
  app: AppStore,
  id: string,
  key: string,
  value: unknown,
) {
  let pending = pendingByApp.get(app);
  if (!pending) pendingByApp.set(app, (pending = new Map()));
  const entry = pending.get(id);
  const values = new Map(entry?.values);
  values.set(key, value);
  if (stateSize(canonicalJson(Object.fromEntries(values))) > maxStateBytes) {
    throw new Error("Interactive note state exceeds 64 KB.");
  }
  clearTimeout(entry?.timer);
  pending.set(id, {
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
      if (value !== null) entries.push([key.slice(prefix.length), JSON.parse(value)]);
    }
  } catch {}
  return Object.fromEntries(entries);
}

export function saveInteractiveLocalState(id: string, key: string, json: string) {
  try {
    localStorage.setItem(localStatePrefix(id) + key, json);
  } catch {}
}
