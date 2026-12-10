import {
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js";
import type { AppStore } from "../app/types";
import {
  newNote,
  noteCreationDate,
  noteDescription,
  parseTags,
  preview,
  searchNotes,
  untitledTitles,
  type InteractivePermission,
  type Note,
} from "../notes";

/** What interactive notes see of a note. */
export type NoteInfo = {
  id: string;
  title: string;
  kind: Note["kind"];
  tags: string[];
  created: string;
  updated: number;
  description?: string;
  markdown?: string;
  text: string;
};

export type NoteChange = {
  title?: string;
  markdown?: string;
  tags?: string[];
  addTags?: string[];
  removeTags?: string[];
};

/** Note → info, cached per note object so unchanged notes keep identity. */
const infos = new WeakMap<Note, NoteInfo>();

export function noteInfo(note: Note): NoteInfo {
  let info = infos.get(note);
  if (!info) {
    info = Object.freeze({
      id: note.id,
      title: note.title,
      kind: note.kind,
      tags: Object.freeze([...(note.tags ?? [])]) as string[],
      created: noteCreationDate(note),
      updated: note.updated,
      ...(noteDescription(note) && { description: noteDescription(note) }),
      ...(note.kind === "markdown" && { markdown: note.markdown }),
      text: preview(note).slice(0, 2000),
    });
    infos.set(note, info);
  }
  return info;
}

/** Notes matching a search query (#tags, text, created:), newest first without one. */
export function queryNotes(notes: Note[], query = "") {
  if (!query.trim())
    return [...notes].sort((a, b) => b.updated - a.updated).map(noteInfo);
  return searchNotes(notes, query).map((result) => noteInfo(result.note));
}

/** Applies an SDK note change; throws a readable Error for invalid ones. */
export function applyNoteChange(note: Note, change: NoteChange): Note {
  const next: Note = { ...note };
  if (change.title !== undefined) {
    const title = String(change.title).trim().slice(0, 80);
    if (!title) throw new Error("A note's title can't be empty.");
    next.title = title;
  }
  if (change.markdown !== undefined) {
    if (note.kind !== "markdown")
      throw new Error("Only Markdown notes have Markdown text.");
    next.markdown = String(change.markdown);
  }
  if (change.tags || change.addTags || change.removeTags) {
    const remove = new Set(
      parseTags((change.removeTags ?? []).join(",")).map((tag) => tag.toLowerCase()),
    );
    const base = change.tags ? parseTags(change.tags.join(",")) : (note.tags ?? []);
    const kept = base.filter((tag) => !remove.has(tag.toLowerCase()));
    const have = new Set(kept.map((tag) => tag.toLowerCase()));
    const added = parseTags((change.addTags ?? []).join(",")).filter(
      (tag) => !have.has(tag.toLowerCase()),
    );
    next.tags = [...kept, ...added];
  }
  const changed =
    next.title !== note.title ||
    next.markdown !== note.markdown ||
    JSON.stringify(next.tags ?? []) !== JSON.stringify(note.tags ?? []);
  return changed ? { ...next, updated: Date.now() } : note;
}

const stateDelay = 1000;
/** state.json stays small: it syncs with Git like the rest of the note. */
const maxStateBytes = 64 * 1024;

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

function localStateKey(noteId: string, key: string) {
  return `itonox-interactive:${noteId}:${key}`;
}

/**
 * The `itonox` global of one interactive note. Create it inside the note's
 * reactive owner: accessors and saved state clean up with it.
 */
export function createNodeSdk(app: AppStore, noteId: string) {
  const self = () => app.notesById().get(noteId);
  const permissions = () => self()?.interactive?.meta.permissions ?? [];
  const require = (permission: InteractivePermission) => {
    if (!untrack(permissions).includes(permission))
      throw new Error(
        `This interactive note needs the "${permission}" permission. Ask Claude to add it.`,
      );
  };

  // Aborted when the note unmounts: pass it to addEventListener and fetch.
  const controller = new AbortController();
  onCleanup(() => controller.abort());

  // Synced state: written to state.json a moment after the last change.
  const pending = new Map<string, string>();
  let stateTimer: ReturnType<typeof setTimeout> | undefined;
  function flushState() {
    clearTimeout(stateTimer);
    stateTimer = undefined;
    if (!pending.size) return;
    const values = Object.fromEntries(
      [...pending].map(([key, json]) => [key, JSON.parse(json) as unknown]),
    );
    pending.clear();
    app.update(noteId, (note) => {
      if (!note.interactive) return note;
      const current = note.interactive.state ?? {};
      const state = { ...current, ...values };
      if (canonicalJson(state) === canonicalJson(current)) return note;
      if (canonicalJson(state).length > maxStateBytes) {
        console.warn(
          "Interactive note state is over 64 KB; keep large data in notes or assets.",
        );
        return note;
      }
      return { ...note, interactive: { ...note.interactive, state } };
    });
  }
  onCleanup(flushState);

  const sdk = {
    useNotes(query?: string | (() => string)): Accessor<NoteInfo[]> {
      return createMemo(() =>
        queryNotes(app.notes(), typeof query === "function" ? query() : query),
      );
    },
    useNote(id: string | (() => string)): Accessor<NoteInfo | undefined> {
      return createMemo(() => {
        const note = app.notesById().get(typeof id === "function" ? id() : id);
        return note && noteInfo(note);
      });
    },
    getNotes(query?: string) {
      return queryNotes(app.latestNotes(), query);
    },
    getNote(id: string) {
      const note = app.latestNotes().find((item) => item.id === id);
      return note && noteInfo(note);
    },
    tags() {
      return app
        .categories()
        .map(({ tag, color, icon }) => ({ tag, color, icon }));
    },
    updateNote(id: string, change: NoteChange) {
      require("notes:write");
      const note = app.latestNotes().find((item) => item.id === id);
      if (!note) throw new Error(`No note has the ID ${id}.`);
      const next = applyNoteChange(note, change ?? {});
      if (next !== note) app.update(id, () => next);
      return noteInfo(next);
    },
    createNote(options: {
      kind?: "markdown" | "canvas";
      title?: string;
      tags?: string[];
      markdown?: string;
    } = {}) {
      require("notes:write");
      const kind = options.kind === "canvas" ? "canvas" : "markdown";
      if (options.markdown !== undefined && kind !== "markdown")
        throw new Error("Only Markdown notes take Markdown text.");
      const created: Note = {
        ...newNote(kind, String(options.title ?? "").trim().slice(0, 80) || untitledTitles[kind]),
        ...(options.tags?.length && { tags: parseTags(options.tags.join(",")) }),
        ...(options.markdown !== undefined && { markdown: String(options.markdown) }),
      };
      app.commit([created, ...app.latestNotes()]);
      return created.id;
    },
    openNote(id: string) {
      if (!app.latestNotes().some((item) => item.id === id))
        throw new Error(`No note has the ID ${id}.`);
      app.open(id, undefined, true);
    },
    self: createMemo(() => {
      const note = self();
      if (!note) return undefined;
      return {
        ...noteInfo(note),
        permissions: note.interactive?.meta.permissions ?? [],
        assets: note.interactive?.assets ?? [],
      };
    }),
    signal: controller.signal,
    /**
     * Like createSignal, saved in the note's state.json, so it syncs with
     * the note. For durable settings (chosen project, columns, presets).
     */
    useSyncedState<T>(key: string, initial: T): [Accessor<T>, (value: T | ((previous: T) => T)) => T] {
      const saved = untrack(self)?.interactive?.state;
      const [value, setValue] = createSignal<T>(
        (saved && key in saved ? (saved[key] as T) : initial) as Exclude<T, Function>,
      );
      const set = (next: T | ((previous: T) => T)) => {
        const resolved =
          typeof next === "function"
            ? (next as (previous: T) => T)(untrack(value))
            : next;
        setValue(() => resolved);
        pending.set(key, canonicalJson(resolved));
        clearTimeout(stateTimer);
        stateTimer = setTimeout(flushState, stateDelay);
        return resolved;
      };
      return [value, set];
    },
    /**
     * Like createSignal, saved on this device only (not synced). For view
     * state: the open tab, filters, zoom, playback.
     */
    useLocalState<T>(key: string, initial: T): [Accessor<T>, (value: T | ((previous: T) => T)) => T] {
      const storageKey = localStateKey(noteId, key);
      let saved: T = initial;
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw !== null) saved = JSON.parse(raw) as T;
      } catch {}
      const [value, setValue] = createSignal<T>(saved as Exclude<T, Function>);
      const set = (next: T | ((previous: T) => T)) => {
        const resolved =
          typeof next === "function"
            ? (next as (previous: T) => T)(untrack(value))
            : next;
        setValue(() => resolved);
        try {
          localStorage.setItem(storageKey, JSON.stringify(resolved ?? null));
        } catch {}
        return resolved;
      };
      return [value, set];
    },
    asset(name: string) {
      return `itonox://node/${encodeURIComponent(noteId)}/assets/${encodeURIComponent(name)}`;
    },
    assets() {
      return self()?.interactive?.assets ?? [];
    },
    appearance() {
      return app.appearance();
    },
  };
  return Object.freeze(sdk);
}

export type NodeSdk = ReturnType<typeof createNodeSdk>;
