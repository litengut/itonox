import type { ConflictInfo, Note } from "./types";

export function conflictOf(note: Note): ConflictInfo | undefined {
  return note.properties.conflict as ConflictInfo | undefined;
}

export function isConflictCopy(note: Note): boolean {
  return conflictOf(note) !== undefined;
}
