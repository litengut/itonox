import { createMemo, createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import { nox } from "@nox/core/bridge";
import type { Form } from "@nox/core/extensions";
import { points } from "@nox/core/extensions";
import {
  defaultCopiesProperty,
  copyNoteData,
  isKind,
  isEmptyNote,
  kindSpec,
  newNoteId,
  noteFromTemplate,
  noteTitle,
  type Note,
  type NoteKind,
} from "@nox/core/notes";
import {
  prop,
  withProp,
  type PropertyCatalog,
  type PropertyValues,
} from "@nox/core/properties";
import { noteTab, type TabKey } from "@nox/core/spaces";
import { copyApprovals } from "@nox/interactive/blocks/approvals";
import { isStatePropertyId } from "@nox/interactive/types";
import { trustSource } from "@nox/interactive/renderer/trust";
import { aiPropertyKeys } from "@nox/query/aiIndex";
import { hasTag, readTags, withTags } from "@nox/query/tags";
import { changedNoteIds, createNotePositions } from "./noteList";
import { buildNote, createNoteService, touched } from "./noteService";
import { createSaveQueue, type SaveStatus } from "./saveQueue";

/** What the notes need from the app: a small, explicit surface instead of the store. */
export type NotesHost = {
  catalog: PropertyCatalog;
  ready: Accessor<boolean>;
  /** Whether editing is paused (a sync, say). */
  locked: () => boolean;
  /** Runs before each write of notes, e.g. to save the property config they depend on. */
  prepareSave: () => Promise<void>;
  setSaveStatus: (status: SaveStatus) => void;
  setMessage: (message: string) => void;
  /** Called with the ids a successful write covered. */
  onSaved: (ids: string[]) => void;
  /** Drops tabs and pins of notes that are no longer in `notes`. */
  pruneMissing: (notes: Note[]) => void;
  /** The shown tab, always up to date. */
  activeKey: () => TabKey | null;
  /** The tabs of the shown space, always up to date. */
  activeTabs: () => readonly TabKey[];
  keepTab: (key: TabKey) => void;
  closeTab: (key: TabKey) => void;
  open: (id: string | null, element?: string, keep?: boolean) => void;
  ask: (form: Form) => void;
  /** Waits for pending note saves; false when the last one failed. */
  saved: () => Promise<boolean>;
};

/**
 * The library's notes: the list with its plain mirror, saving it through the
 * save queue, and creating, renaming and deleting notes.
 */
export function createNotesState(host: NotesHost) {
  // Plain mirrors: signal writes apply after a flush; handlers read these.
  let notesNow: Note[] = [];
  let loaded = false;

  const [notes, setNotesSignal] = createSignal<Note[]>([]);

  // An edit replaces one note: patch a copy of the last map instead of
  // indexing every note again.
  let byIdSource: readonly Note[] = [];
  const notesById = createMemo<Map<string, Note>>((previous) => {
    const list = notes();
    const source = byIdSource;
    byIdSource = list;
    if (previous && source.length === list.length) {
      const next = new Map(previous);
      let index = 0;
      for (; index < list.length; index++) {
        const item = list[index]!;
        if (item === source[index]) continue;
        if (item.id !== source[index]!.id) break;
        next.set(item.id, item);
      }
      if (index === list.length) return next;
    }
    return new Map(list.map((item) => [item.id, item]));
  });

  function setNotesNow(next: Note[], sameIds = false) {
    const prev = notesNow;
    notesNow = next;
    setNotesSignal(next);
    if (loaded && !sameIds) {
      // Only prune spaces when note ids may have been removed (not on edits).
      const removed =
        next.length < prev.length ||
        (prev.length > 0 &&
          next.length === prev.length &&
          prev.some((item, i) => next[i]?.id !== item.id));
      if (removed) host.pruneMissing(next);
    }
  }

  const positions = createNotePositions();

  // Failed writes stay queued and are retried with the next save.
  const saveQueue = createSaveQueue({
    saveChanges: (changes) => nox.saveChanges(changes),
    latest: (id) => positions.find(notesNow, id),
    prepare: host.prepareSave,
    onStatus: host.setSaveStatus,
    onSaved: host.onSaved,
    onError: (error) => host.setMessage(String(error)),
  });

  function commit(next: Note[]) {
    if (host.locked()) return;
    const changed = changedNoteIds(notesNow, next);
    setNotesNow(next);
    saveQueue.change(changed);
  }

  function update(id: string, change: (note: Note) => Note) {
    if (host.locked()) return;
    const index = positions.indexOf(notesNow, id);
    if (index < 0) return;
    const item = notesNow[index]!;
    const changed = change(item);
    if (changed === item) return;
    // One note changed: no need to compare the whole list.
    const next = notesNow.slice();
    next[index] = touched(changed);
    positions.carry(next);
    setNotesNow(next, true);
    saveQueue.change([id]);
    host.keepTab(noteTab(id));
  }

  const noteService = createNoteService({
    notes,
    byId: notesById,
    latest: () => notesNow,
    commit,
    edit: update,
    createAndOpen: (kind) => create(kind),
    createFromTemplate: (templateId) => createFromTemplate(templateId),
    createTagged: (tags, place, initial) => createTagged(tags, place, initial),
    rename: (id, title) => renameNote(id, title),
    remove: (id, opts) => (opts?.ask ? deleteNote(id) : removeById(id)),
    removeTagged: (tag) => deleteNotesWithTag(tag),
    removeEmpty: () => deleteEmptyNotes(),
    catalog: host.catalog,
    saved: host.saved,
  });

  function removeById(id: string) {
    const target = positions.find(notesNow, id);
    if (target) removeNoteLocally(target);
  }

  function create(kind: NoteKind) {
    if (!host.ready()) return;
    const created = buildNote(kind);
    if (isKind(created, "interactive")) {
      trustSource(
        created.id,
        created.source,
        prop(created, "interactive:permissions"),
      );
    }
    commit([created, ...notesNow]);
    host.open(created.id);
  }

  /** The properties a note made from a template copies: editable ones, minus the AI index and widget state. */
  const copiesFromTemplate = (id: string) =>
    defaultCopiesProperty(host.catalog.get(id)) &&
    !aiPropertyKeys.includes(id) &&
    !isStatePropertyId(id);

  /** A new note with a copy of a template note's content. */
  function createFromTemplate(templateId: string) {
    if (!host.ready()) return;
    const template = notesNow.find((item) => item.id === templateId);
    if (!template) return;
    const kind = prop(template, "kind");
    const spec = kindSpec(kind);
    const now = Date.now();
    const copy = noteFromTemplate(template, {
      newId: newNoteId(),
      copy: (data) => copyNoteData(template, data),
      copiesProperty: copiesFromTemplate,
    });
    // The rule copies editable properties only: the new note's own are set here.
    const created = {
      ...copy,
      properties: {
        ...copy.properties,
        title: spec?.untitled ?? "Untitled",
        kind: kind ?? "",
        created: now,
        modified: now,
      },
    };
    void copyApprovals(template, created);
    commit([created, ...notesNow]);
    host.open(created.id);
  }

  const renameNote = (id: string, title: string) =>
    update(id, (item) => withProp(item, "title", title));

  // ---------------------------------------------------------------- deleting
  function removeNoteLocally(target: Note) {
    const key = noteTab(target.id);
    if (
      host.activeKey() === key ||
      host.activeTabs().includes(key)
    )
      host.closeTab(key);
    commit(notesNow.filter((item) => item.id !== target.id));
  }

  /** Asks first; deletes every note carrying `tag` from this device. */
  function deleteNotesWithTag(tag: string) {
    const targets = notesNow.filter((item) => hasTag(item, tag));
    if (!targets.length) return;
    const count = targets.length;
    // Notes a sync source brings back; each source words its own notice.
    const notices = points.syncLinks
      .items()
      .flatMap((link) => {
        const returning = targets.filter((item) => item.properties[link.linkProperty]).length;
        return returning && link.returnsOnSync ? [link.returnsOnSync(returning)] : [];
      })
      .join("");
    host.ask({
      title: count === 1 ? "Delete tagged note" : "Delete tagged notes",
      label: "",
      value: "",
      detail:
        `Delete ${count} ${
          count === 1 ? "note" : "notes"
        } tagged “${tag}” from this device?` +
        notices,
      confirmLabel: count === 1 ? "Delete note" : `Delete ${count} notes`,
      destructive: true,
      confirm: () => {
        const ids = new Set(targets.map((item) => item.id));
        const tabs = host.activeTabs();
        for (const id of ids) {
          const key = noteTab(id);
          if (host.activeKey() === key || tabs.includes(key)) host.closeTab(key);
        }
        commit(notesNow.filter((item) => !ids.has(item.id)));
      },
    });
  }

  /** Asks first; deletes every untitled note without content from this device. */
  function deleteEmptyNotes() {
    // Notes a sync source brings back on the next sync stay.
    const returning = points.syncLinks.items().filter((link) => link.returnsOnSync);
    const targets = notesNow.filter(
      (item) =>
        isEmptyNote(item) && !returning.some((link) => item.properties[link.linkProperty]),
    );
    if (!targets.length) {
      host.setMessage("No empty notes.");
      return;
    }
    const count = targets.length;
    host.ask({
      title: count === 1 ? "Delete empty note" : "Delete empty notes",
      label: "",
      value: "",
      detail: `Delete ${count} untitled ${
        count === 1 ? "note" : "notes"
      } without content from this device?`,
      confirmLabel: count === 1 ? "Delete note" : `Delete ${count} notes`,
      destructive: true,
      confirm: () => {
        const ids = new Set(targets.map((item) => item.id));
        const tabs = host.activeTabs();
        for (const id of ids) {
          const key = noteTab(id);
          if (host.activeKey() === key || tabs.includes(key)) host.closeTab(key);
        }
        commit(notesNow.filter((item) => !ids.has(item.id)));
      },
    });
  }

  function deleteNote(id: string) {
    const target = notesNow.find((item) => item.id === id);
    if (!target) return;
    if (points.noteDeleters.items().some((deleter) => deleter(target))) return;
    host.ask({
      title: "Delete note",
      label: "",
      value: "",
      detail: `Delete “${noteTitle(target)}” from this device?`,
      confirmLabel: "Delete note",
      destructive: true,
      confirm: () => removeNoteLocally(target),
    });
  }

  function createTagged(
    tags: readonly string[],
    place: string,
    initial?: PropertyValues,
  ) {
    if (!host.ready()) return;
    host.ask({
      title: `New canvas in ${place}`,
      label: "Canvas title",
      confirmLabel: "Create canvas",
      value: "Untitled canvas",
      confirm: (value) => {
        const title = value.trim() || "Untitled canvas";
        const base = buildNote("canvas", { properties: { ...initial, title } });
        const created = withTags(base, [
          ...new Set([...readTags(base), ...tags]),
        ]);
        commit([created, ...notesNow]);
        host.open(created.id, undefined, true);
      },
    });
  }

  return {
    notes,
    notesById,
    /** The current notes, always up to date (not the signal). */
    latest: () => notesNow,
    /** Whether the library's notes have been read from disk. */
    loaded: () => loaded,
    markLoaded: () => {
      loaded = true;
    },
    setNotes: setNotesNow,
    saveQueue,
    noteService,
    commit,
    update,
  };
}

export type NotesState = ReturnType<typeof createNotesState>;
