import type { Accessor } from "solid-js";
import type { NoteService } from "@nox/core/extensions";
import {
  assembleNote,
  isKind,
  kindSpec,
  newNoteId,
  noteData,
  specOf,
  type ChangeOrigin,
  type Note,
  type NoteId,
  type NoteKind,
  type NoteKinds,
  type NoteOf,
} from "@nox/core/notes";
import { withProp, type PropertyCatalog, type PropertyValues } from "@nox/core/properties";

/**
 * A new note of `kind` that is not in the library yet: the kind's empty data
 * with `init`'s fields on top, and the stored `title`, `kind`, `created` and
 * `modified` properties (`init.properties` may override the title).
 */
export function buildNote<K extends NoteKind>(
  kind: K,
  init: { properties?: PropertyValues } & Partial<NoteKinds[K]> = {},
  now = Date.now(),
): NoteOf<K> {
  const spec = kindSpec(kind);
  if (!spec) throw new Error(`Unknown note kind "${kind}".`);
  const { properties, ...fields } = init;
  const note = assembleNote(
    newNoteId(),
    { title: spec.untitled, ...properties, kind, created: now, modified: now },
    { ...spec.create(), ...fields },
  );
  if (!isKind(note, kind)) throw new Error(`Could not create a "${kind}" note.`);
  return note;
}

/** The note with its `modified` time set; the same note when it already has it. */
export function touched<N extends Note>(note: N, now = Date.now()): N {
  return withProp(note, "modified", now);
}

/** Notes read from disk, with each registered kind's `parse` applied. Notes of an unknown kind stay as they are. */
export function parseNotes(raw: readonly Note[]): Note[] {
  return raw.map((note) => {
    const spec = specOf(note);
    if (!spec) return note;
    try {
      return assembleNote(note.id, note.properties, spec.parse(noteData(note)));
    } catch (error) {
      console.warn(`Note ${note.id} has invalid ${spec.kind} data; keeping it as it is.`, error);
      return note;
    }
  });
}

/** What the note service needs from the notes: the operations it names. */
export type NoteServiceDeps = Pick<
  NoteService,
  | "createAndOpen"
  | "createFromTemplate"
  | "createTagged"
  | "rename"
  | "remove"
  | "removeTagged"
  | "removeEmpty"
  | "saved"
  | "edit"
> & {
  notes: Accessor<readonly Note[]>;
  byId: Accessor<ReadonlyMap<NoteId, Note>>;
  latest: () => readonly Note[];
  commit: (next: Note[]) => void;
  catalog: PropertyCatalog;
};

/**
 * The `NoteService` without the signals the app adds (`saveStatus`,
 * `lastOpened`, `openedBucket`, `today`). `commit` writes a new note list (and
 * saves it); `remove` is the delete (with or without asking).
 */
export function createNoteService(
  deps: NoteServiceDeps,
): Omit<NoteService, "saveStatus" | "lastOpened" | "openedBucket" | "today"> {
  const { latest, commit, catalog } = deps;

  function update(id: NoteId, change: (note: Note) => Note, origin: ChangeOrigin = "user") {
    const current = latest();
    const target = current.find((item) => item.id === id);
    if (!target) return;
    const changed = change(target);
    if (changed === target) return;
    // A sync brings the other side's `modified`; everything else is an edit made now.
    const next = origin === "sync" ? changed : touched(changed);
    commit(current.map((item) => (item.id === id ? next : item)));
  }

  return {
    all: deps.notes,
    byId: deps.byId,
    get: (id) => latest().find((item) => item.id === id),
    latest,
    create: (kind, init) => {
      const created = buildNote(kind, init);
      commit([created, ...latest()]);
      return created;
    },
    createAndOpen: deps.createAndOpen,
    createFromTemplate: deps.createFromTemplate,
    createTagged: deps.createTagged,
    edit: deps.edit,
    update,
    setProperty: (id, prop, value) => {
      const entry = catalog.get(prop);
      if (!entry || entry.property.access !== "editable") return false;
      const parsed = value === undefined ? undefined : catalog.parse(entry.property.type, value);
      if (value !== undefined && parsed === undefined) return false;
      if (!latest().some((item) => item.id === id)) return false;
      update(id, (item) => withProp(item, prop, parsed));
      return true;
    },
    rename: deps.rename,
    remove: deps.remove,
    removeTagged: deps.removeTagged,
    removeEmpty: deps.removeEmpty,
    commit: (next) => commit([...next]),
    saved: deps.saved,
  };
}
