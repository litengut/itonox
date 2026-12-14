import {
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js";
import {
  propertyDefinitions,
  readTags,
  validValue,
  withProperty,
  withTags,
} from "@itonox/tags/properties/model";
import type {
  PropertyValue,
  PropertyValues,
} from "@itonox/tags/properties/types";
import type { Appearance, AppStore } from "@itonox/core/register";
import type { UseProperty } from "./propertySignals";
import type { NodeAction, TagSummary } from "./protocol";
import {
  newNote,
  noteCreationDate,
  noteDescription,
  parseTags,
  preview,
  untitledTitles,
  type InteractivePermission,
  type Note,
} from "@itonox/notes";

/** What interactive notes see of a note. */
export type NoteInfo = {
  id: string;
  title: string;
  kind: Note["kind"];
  tags: string[];
  properties: PropertyValues;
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
  properties?: Record<string, PropertyValue | null>;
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
      tags: Object.freeze([...readTags(note)]) as string[],
      properties: Object.freeze(
        Object.fromEntries(
          Object.entries(note.properties ?? {}).map(([id, value]) => [
            id,
            Array.isArray(value) ? Object.freeze([...value]) : value,
          ]),
        ),
      ) as PropertyValues,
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

type NoteSearch = (notes: Note[], query: string) => { note: Note }[];
let searchNotes: NoteSearch = () => {
  throw new Error(
    "Note search was not provided (call provideNoteSearch at startup)",
  );
};
/** The shell provides its note search, which depends on tag packages. */
export function provideNoteSearch(search: NoteSearch) {
  searchNotes = search;
}

/** Notes matching a search query (#tags, text, created:), newest first without one. */
export function queryNotes(notes: Note[], query = "") {
  if (!query.trim())
    return [...notes].sort((a, b) => b.updated - a.updated).map(noteInfo);
  return searchNotes(notes, query).map((result) => noteInfo(result.note));
}

/** Applies an SDK note change; throws a readable Error for invalid ones. */
export function applyNoteChange(note: Note, change: NoteChange): Note {
  let next: Note = { ...note };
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
      parseTags((change.removeTags ?? []).join(",")).map((tag) =>
        tag.toLowerCase(),
      ),
    );
    const base = change.tags
      ? parseTags(change.tags.join(","))
      : readTags(note);
    const kept = base.filter((tag) => !remove.has(tag.toLowerCase()));
    const have = new Set(kept.map((tag) => tag.toLowerCase()));
    const added = parseTags((change.addTags ?? []).join(",")).filter(
      (tag) => !have.has(tag.toLowerCase()),
    );
    next = withTags(next, [...kept, ...added]);
  }
  if (change.properties) {
    const definitions = propertyDefinitions();
    for (const [id, value] of Object.entries(change.properties)) {
      const def = definitions.find((item) => item.id === id);
      if (!def || def.builtIn || !validValue(def, value ?? undefined))
        throw new Error(`Invalid value for custom property ${id}.`);
      next = withProperty(next, id, value ?? undefined);
    }
  }
  const changed =
    JSON.stringify(next.properties) !== JSON.stringify(note.properties) ||
    next.title !== note.title ||
    next.markdown !== note.markdown;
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

export type SandboxSdkHost = {
  notes: Accessor<Note[]>;
  notesById: Accessor<Map<string, Note>>;
  tags: Accessor<TagSummary[]>;
  appearance: Accessor<Appearance>;
  dispatch: (action: NodeAction) => void;
  /** One note by id, tracking only that note. */
  note: (id: string) => Note | undefined;
  /** Shows a change right away; the host's next snapshot replaces it. */
  apply: (note: Note) => void;
  localState: Record<string, unknown>;
  /** Saved synced state of a `solid` block (blocks don't use state.json). */
  syncedState?: Record<string, unknown>;
  /** One property of the note as a signal pair (see propertySignals.ts). */
  useProperty?: UseProperty;
};

function isSandboxHost(
  host: AppStore | SandboxSdkHost,
): host is SandboxSdkHost {
  return "dispatch" in host;
}

/**
 * The `itonox` global of one interactive note. Create it inside the note's
 * reactive owner: accessors and saved state clean up with it.
 */
export function createNodeSdk(host: AppStore | SandboxSdkHost, noteId: string) {
  const sandbox = isSandboxHost(host) ? host : null;
  const app = sandbox ? null : (host as AppStore);
  // Tracks only this note: a per-note signal in the sandbox, a memo by
  // identity over the app's notes otherwise.
  const noteById = (id: string) =>
    sandbox ? sandbox.note(id) : app!.notesById().get(id);
  const self = sandbox ? () => sandbox.note(noteId) : createMemo(() => noteById(noteId));
  const permissions = () => self()?.interactive?.meta.permissions ?? [];
  const require = (permission: InteractivePermission) => {
    if (!untrack(permissions).includes(permission))
      throw new Error(
        `This interactive note needs the "${permission}" permission. Ask the assistant to add it.`,
      );
  };

  // Aborted when the note unmounts: pass it to addEventListener and fetch.
  const controller = new AbortController();
  onCleanup(() => controller.abort());

  // Synced state: written to state.json a moment after the last change (host mode).
  const pending = new Map<string, string>();
  let stateTimer: ReturnType<typeof setTimeout> | undefined;
  function flushState() {
    clearTimeout(stateTimer);
    stateTimer = undefined;
    if (!pending.size || !app) return;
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

  const latestNotes = () => (app ? app.latestNotes() : untrack(host.notes));

  const sdk = {
    useNotes(query?: string | (() => string)): Accessor<NoteInfo[]> {
      return createMemo(() =>
        queryNotes(host.notes(), typeof query === "function" ? query() : query),
      );
    },
    useNote(id: string | (() => string)): Accessor<NoteInfo | undefined> {
      const note = createMemo(() => noteById(typeof id === "function" ? id() : id));
      return createMemo(() => {
        const current = note();
        return current && noteInfo(current);
      });
    },
    getNotes(query?: string) {
      return queryNotes(latestNotes(), query);
    },
    getNote(id: string) {
      const note = latestNotes().find((item) => item.id === id);
      return note && noteInfo(note);
    },
    propertyDefinitions() {
      return structuredClone(propertyDefinitions());
    },
    tags() {
      return sandbox
        ? sandbox.tags()
        : app!
            .categories()
            .map(({ tag, color, icon }) => ({ tag, color, icon }));
    },
    updateNote(id: string, change: NoteChange) {
      require("notes:write");
      const note = latestNotes().find((item) => item.id === id);
      if (!note) throw new Error(`No note has the ID ${id}.`);
      const next = applyNoteChange(note, change ?? {});
      if (next !== note) {
        if (sandbox) {
          sandbox.apply(next);
          sandbox.dispatch({ type: "update", id, change: change ?? {} });
        }
        else app!.update(id, () => next);
      }
      return noteInfo(next);
    },
    createNote(
      options: {
        kind?: "markdown" | "canvas";
        title?: string;
        tags?: string[];
        markdown?: string;
      } = {},
    ) {
      require("notes:write");
      const kind = options.kind === "canvas" ? "canvas" : "markdown";
      if (options.markdown !== undefined && kind !== "markdown")
        throw new Error("Only Markdown notes take Markdown text.");
      const title =
        String(options.title ?? "")
          .trim()
          .slice(0, 80) || untitledTitles[kind];
      const tags = parseTags((options.tags ?? []).join(","));
      const created: Note = withTags(
        {
          ...newNote(kind, title),
          ...(options.markdown !== undefined && {
            markdown: String(options.markdown),
          }),
        },
        tags,
      );
      if (sandbox) {
        sandbox.dispatch({
          type: "create",
          id: created.id,
          kind,
          title: created.title,
          ...(tags.length && { tags }),
          ...(options.markdown !== undefined && {
            markdown: String(options.markdown),
          }),
        });
      } else {
        app!.commit([created, ...app!.latestNotes()]);
      }
      return created.id;
    },
    openNote(id: string) {
      if (!latestNotes().some((item) => item.id === id))
        throw new Error(`No note has the ID ${id}.`);
      if (sandbox) sandbox.dispatch({ type: "open", id });
      else app!.open(id, undefined, true);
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
    useSyncedState<T>(
      key: string,
      initial: T,
    ): [Accessor<T>, (value: T | ((previous: T) => T)) => T] {
      const saved = sandbox?.syncedState ?? untrack(self)?.interactive?.state;
      const [value, setValue] = createSignal<T>(
        (saved && key in saved ? (saved[key] as T) : initial) as Exclude<
          T,
          Function
        >,
      );
      const set = (next: T | ((previous: T) => T)) => {
        const resolved =
          typeof next === "function"
            ? (next as (previous: T) => T)(untrack(value))
            : next;
        setValue(() => resolved);
        const json = canonicalJson(resolved);
        if (sandbox) {
          if (sandbox.syncedState) sandbox.syncedState[key] = resolved;
          sandbox.dispatch({ type: "state", key, json });
        } else {
          pending.set(key, json);
          clearTimeout(stateTimer);
          stateTimer = setTimeout(flushState, stateDelay);
        }
        return resolved;
      };
      return [value, set];
    },
    /**
     * `get()` displays the local preview or the shared value. `get.shared()`
     * ignores previews and `get.previewing()` tracks whether one is active.
     * `set(value)` publishes immediately. Use `set.preview(value)` for a local
     * edit, then `set.commit()` to publish it or `set.cancel()` to discard it.
     */
    useProperty<T = unknown>(name: string) {
      if (!sandbox?.useProperty)
        throw new Error("Properties aren't available here.");
      return sandbox.useProperty<T>(name);
    },
    /**
     * Like createSignal, saved on this device only (not synced). For view
     * state: the open tab, filters, zoom, playback.
     */
    useLocalState<T>(
      key: string,
      initial: T,
    ): [Accessor<T>, (value: T | ((previous: T) => T)) => T] {
      const storageKey = localStateKey(noteId, key);
      let saved: T = initial;
      if (sandbox) {
        if (key in sandbox.localState) saved = sandbox.localState[key] as T;
      } else {
        try {
          const raw = localStorage.getItem(storageKey);
          if (raw !== null) saved = JSON.parse(raw) as T;
        } catch {}
      }
      const [value, setValue] = createSignal<T>(saved as Exclude<T, Function>);
      const set = (next: T | ((previous: T) => T)) => {
        const resolved =
          typeof next === "function"
            ? (next as (previous: T) => T)(untrack(value))
            : next;
        setValue(() => resolved);
        const json = JSON.stringify(resolved ?? null);
        if (sandbox) {
          sandbox.localState[key] = resolved;
          sandbox.dispatch({ type: "local", key, json });
        } else {
          try {
            localStorage.setItem(storageKey, json);
          } catch {}
        }
        return resolved;
      };
      return [value, set];
    },
    asset(name: string) {
      return `itonox://node/${encodeURIComponent(
        noteId,
      )}/assets/${encodeURIComponent(name)}`;
    },
    assets() {
      return self()?.interactive?.assets ?? [];
    },
    appearance() {
      return host.appearance();
    },
  };
  return Object.freeze(sdk);
}

export type NodeSdk = ReturnType<typeof createNodeSdk>;
