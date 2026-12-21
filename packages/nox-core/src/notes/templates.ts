import type { PropertyEntry, PropertyId } from "../properties/types";
import { assembleNote } from "./note";
import type { Note, NoteId } from "./types";

/** A template is any note with the `template` property set. */
export function isTemplate(note: Note): boolean {
  return note.properties.template === true;
}

/**
 * Derived copy rule: `kind` and "editable" properties copy to a new note,
 * except `title` and `template`. Unknown properties don't copy.
 */
export function defaultCopiesProperty(entry: PropertyEntry | undefined) {
  if (!entry) return false;
  const { id, access } = entry.property;
  return id === "kind" || (access === "editable" && id !== "title" && id !== "template");
}

/**
 * New note from a template: fresh id, the kind's data copied (`copy`, default
 * structuredClone) and only the properties `copiesProperty` accepts (plus `kind`).
 */
export function noteFromTemplate(
  template: Note,
  opts: {
    newId: NoteId;
    copy?: (data: Record<string, unknown>) => Record<string, unknown>;
    copiesProperty: (id: PropertyId) => boolean;
  },
): Note {
  const { id: _id, properties, ...data } = template;
  const copied = (opts.copy ?? structuredClone)(data);
  const kept = Object.fromEntries(
    Object.entries(properties).filter(([id]) => id === "kind" || opts.copiesProperty(id)),
  );
  return assembleNote(opts.newId, structuredClone(kept), copied);
}
