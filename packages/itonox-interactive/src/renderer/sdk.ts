import {
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js";
import {
  prop,
  withProp,
  type PropertyCatalog,
  type PropertyValue,
  type PropertyValues,
} from "@itonox/core/properties";
import { propertySnapshot } from "./propertySnapshot";
import type { Appearance } from "@itonox/core/register";
import type { UseProperty } from "./propertySignals";
import type { NodeAction, TagSummary } from "./protocol";
import { decodeState, encodeState, stateProperty } from "../syncedState";
import type { InteractivePermission } from "@itonox/interactive/types";
import {
  isKind,
  newNoteId,
  noteCreationDate,
  noteModified,
  notePreview,
  noteTitle,
  untitledTitle,
  type Note,
} from "@itonox/core/notes";
import { noteDescription } from "@itonox/agent/aiIndex";
import { parseTags, readTags, withTags } from "@itonox/query/tags";

/** What interactive notes see of a note. */
export type NoteInfo = {
  id: string;
  title: string;
  kind: string;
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
      title: noteTitle(note),
      kind: String(note.properties.kind ?? ""),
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
      updated: noteModified(note),
      ...(noteDescription(note) && { description: noteDescription(note) }),
      ...(isKind(note, "markdown") && { markdown: note.text }),
      text: notePreview(note).slice(0, 2000),
    });
    infos.set(note, info);
  }
  return info;
}

type NoteSearch = (
  notes: Note[],
  query: string,
  catalog: PropertyCatalog,
) => { note: Note }[];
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
export function queryNotes(catalog: PropertyCatalog, notes: Note[], query = "") {
  if (!query.trim())
    return [...notes]
      .sort((a, b) => noteModified(b) - noteModified(a))
      .map(noteInfo);
  return searchNotes(notes, query, catalog).map((result) => noteInfo(result.note));
}

/** Applies an SDK note change; throws a readable Error for invalid ones. */
export function applyNoteChange(
  note: Note,
  change: NoteChange,
  catalog: PropertyCatalog,
): Note {
  let next: Note = { ...note };
  let textChanged = false;
  if (change.title !== undefined) {
    const title = String(change.title).trim().slice(0, 80);
    if (!title) throw new Error("A note's title can't be empty.");
    next = withProp(next, "title", title);
  }
  if (change.markdown !== undefined) {
    if (!isKind(next, "markdown"))
      throw new Error("Only Markdown notes have Markdown text.");
    const nextText = String(change.markdown);
    if (nextText !== next.text) textChanged = true;
    const updated = { ...next, text: nextText };
    next = updated;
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
    for (const [id, value] of Object.entries(change.properties)) {
      const property = catalog.get(id)?.property;
      const parsed =
        property && value !== null ? catalog.parse(property.type, value) : undefined;
      if (
        !property ||
        property.owner !== "user" ||
        property.access !== "editable" ||
        (value !== null && parsed === undefined)
      )
        throw new Error(`Invalid value for custom property ${id}.`);
      next = withProp(next, id, parsed);
    }
  }
  const changed =
    textChanged ||
    JSON.stringify(next.properties) !== JSON.stringify(note.properties);
  return changed ? withProp(next, "modified", Date.now()) : note;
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
  /** The `solid` block this code renders; its synced state is its own. */
  blockId?: string;
  /** One property of the note as a signal pair (see propertySignals.ts). */
  useProperty: UseProperty;
  /** The properties the note's frame knows, for queries and definitions. */
  catalog: PropertyCatalog;
};

/**
 * The `itonox` global of one interactive note. Create it inside the note's
 * reactive owner: accessors and saved state clean up with it.
 */
export function createNodeSdk(host: SandboxSdkHost, noteId: string) {
  // Tracks only this note: a per-note signal in the sandbox.
  const self = () => host.note(noteId);
  const permissions = () => {
    const current = self();
    return (current && prop(current, "interactive:permissions")) ?? [];
  };
  const require = (permission: InteractivePermission) => {
    if (!untrack(permissions).includes(permission))
      throw new Error(
        `This interactive note needs the "${permission}" permission. Ask the assistant to add it.`,
      );
  };

  // Aborted when the note unmounts: pass it to addEventListener and fetch.
  const controller = new AbortController();
  onCleanup(() => controller.abort());

  const latestNotes = () => untrack(host.notes);

  const sdk = {
    useNotes(query?: string | (() => string)): Accessor<NoteInfo[]> {
      return createMemo(() =>
        queryNotes(host.catalog, host.notes(), typeof query === "function" ? query() : query),
      );
    },
    useNote(id: string | (() => string)): Accessor<NoteInfo | undefined> {
      const note = createMemo(() => host.note(typeof id === "function" ? id() : id));
      return createMemo(() => {
        const current = note();
        return current && noteInfo(current);
      });
    },
    getNotes(query?: string) {
      return queryNotes(host.catalog, latestNotes(), query);
    },
    getNote(id: string) {
      const note = latestNotes().find((item) => item.id === id);
      return note && noteInfo(note);
    },
    propertyDefinitions() {
      return structuredClone(propertySnapshot(host.catalog));
    },
    tags() {
      return host.tags();
    },
    updateNote(id: string, change: NoteChange) {
      require("notes:write");
      const note = latestNotes().find((item) => item.id === id);
      if (!note) throw new Error(`No note has the ID ${id}.`);
      const next = applyNoteChange(note, change ?? {}, host.catalog);
      if (next !== note) {
        host.apply(next);
        host.dispatch({ type: "update", id, change: change ?? {} });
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
          .slice(0, 80) || untitledTitle(kind);
      const tags = parseTags((options.tags ?? []).join(","));
      const id = newNoteId();
      host.dispatch({
        type: "create",
        id,
        kind,
        title,
        ...(tags.length && { tags }),
        ...(options.markdown !== undefined && {
          markdown: String(options.markdown),
        }),
      });
      return id;
    },
    openNote(id: string) {
      if (!latestNotes().some((item) => item.id === id))
        throw new Error(`No note has the ID ${id}.`);
      host.dispatch({ type: "open", id });
    },
    self: createMemo(() => {
      const note = self();
      if (!note) return undefined;
      return {
        ...noteInfo(note),
        permissions: prop(note, "interactive:permissions") ?? [],
        assets: isKind(note, "interactive") ? (note.assets ?? []) : [],
      };
    }),
    signal: controller.signal,
    /**
     * Like createSignal, saved as a property of the note named after `key`
     * (so it syncs with the note). For durable settings (chosen project,
     * columns, presets).
     */
    useSyncedState<T>(
      key: string,
      initial: T,
    ): [Accessor<T>, (value: T | ((previous: T) => T)) => T] {
      const name = stateProperty(key, host.blockId);
      const [stored, setStored] = host.useProperty<PropertyValue>(name);
      const value = () => {
        const saved = stored();
        return (saved === undefined ? initial : decodeState(saved)) as T;
      };
      const set = (next: T | ((previous: T) => T)) => {
        const resolved =
          typeof next === "function"
            ? (next as (previous: T) => T)(untrack(value))
            : next;
        setStored(encodeState(resolved) ?? null);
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
      return host.useProperty<T>(name);
    },
    /**
     * Like createSignal, saved on this device only (not synced). For view
     * state: the open tab, filters, zoom, playback.
     */
    useLocalState<T>(
      key: string,
      initial: T,
    ): [Accessor<T>, (value: T | ((previous: T) => T)) => T] {
      const saved: T =
        key in host.localState ? (host.localState[key] as T) : initial;
      const [value, setValue] = createSignal<T>(saved as Exclude<T, Function>);
      const set = (next: T | ((previous: T) => T)) => {
        const resolved =
          typeof next === "function"
            ? (next as (previous: T) => T)(untrack(value))
            : next;
        setValue(() => resolved);
        const json = JSON.stringify(resolved ?? null);
        host.localState[key] = resolved;
        host.dispatch({ type: "local", key, json });
        return resolved;
      };
      return [value, set];
    },
    asset(name: string) {
      const files = (self() as { websiteAssets?: Record<string, string> } | undefined)?.websiteAssets;
      if (files) return Object.hasOwn(files, name) ? files[name] : "";
      return `itonox://node/${encodeURIComponent(
        noteId,
      )}/assets/${encodeURIComponent(name)}`;
    },
    assets() {
      const note = self();
      return note && isKind(note, "interactive") ? (note.assets ?? []) : [];
    },
    appearance() {
      return host.appearance();
    },
  };
  return Object.freeze(sdk);
}

