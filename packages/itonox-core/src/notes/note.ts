import type { Note, NoteId, NoteKind, NoteOf } from "./types";
import type { PropertyValues } from "../properties/types";

/** Top-level names kinds may not use for their content fields. */
export const RESERVED_NOTE_FIELDS = ["id", "properties"] as const;

/** Read the kind property to narrow the note to its content fields. */
export function isKind<K extends NoteKind>(
  note: Note,
  kind: K,
): note is NoteOf<K> {
  return (note.properties.kind as unknown) === kind;
}

/** Spread a kind's content fields onto `{ id, properties }`. Rejects reserved names. */
export function assembleNote(
  id: NoteId,
  properties: PropertyValues,
  data: object,
): Note {
  for (const key of RESERVED_NOTE_FIELDS) {
    if (key in data) throw new Error(`Note data may not use "${key}"`);
  }
  return { ...data, id, properties };
}

/** The kind's content fields: everything except `id` and `properties`. */
export function noteData(note: Note): Record<string, unknown> {
  const { id: _id, properties: _properties, ...rest } = note;
  return rest;
}

export function newNoteId(): NoteId {
  return crypto.randomUUID();
}
