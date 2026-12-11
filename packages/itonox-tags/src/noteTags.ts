import { noteCreationDate, type Note } from "@itonox/notes";
import { timeTags } from "./timeTags";

/** The automatic tag holding a note's creation date, like `created:2026-01-01`. */
export function creationDateTag(note: Note) {
  return `created:${noteCreationDate(note)}`;
}

/** A note's own tags plus its automatic ones: creation date, modified and opened. */
export function noteTags(note: Note) {
  return [...(note.tags ?? []), creationDateTag(note), ...timeTags(note)];
}
