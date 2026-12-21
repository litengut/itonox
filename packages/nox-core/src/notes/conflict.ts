import { withProp } from "../properties/values";
import { noteData } from "./note";
import type { ConflictInfo, Note, NoteId } from "./types";

/** A copy of `note` with a new id and the hidden `conflict` property set. */
export function splitConflict(
  note: Note,
  source: string,
  opts: {
    newId: NoteId;
    at: number;
    summary?: string;
    copy?: (data: Record<string, unknown>) => Record<string, unknown>;
  },
): Note {
  const info: ConflictInfo = { of: note.id, source, at: opts.at };
  if (opts.summary !== undefined) info.summary = opts.summary;
  const copy = opts.copy
    ? opts.copy(noteData(note))
    : structuredClone(noteData(note));
  return withProp(
    { ...copy, id: opts.newId, properties: structuredClone(note.properties) } as Note,
    "conflict",
    info,
  );
}

export function conflictOf(note: Note): ConflictInfo | undefined {
  return note.properties.conflict as ConflictInfo | undefined;
}

export function isConflictCopy(note: Note): boolean {
  return conflictOf(note) !== undefined;
}
