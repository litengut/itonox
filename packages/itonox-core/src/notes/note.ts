import type { Note, NoteId, NoteKind, NoteOf } from "./types";
import type { PropertyValues } from "../properties/types";
import { prop } from "../properties/values";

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

/** The note's title (the stored `title` property); "" when unset. */
export function noteTitle(note: Note): string {
  return prop(note, "title") ?? "";
}

/** When the note was created (epoch ms); 0 when unset. */
export function noteCreated(note: Note): number {
  return prop(note, "created") ?? 0;
}

/** When the note last changed (epoch ms); 0 when unset. */
export function noteModified(note: Note): number {
  return prop(note, "modified") ?? 0;
}

/** Local `YYYY-MM-DD` of a timestamp. */
export function noteDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

/** The day the note was created, as `YYYY-MM-DD`. */
export function noteCreationDate(note: Note): string {
  return noteDateKey(noteCreated(note) || noteModified(note));
}
