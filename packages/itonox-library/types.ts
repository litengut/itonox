import type { Note } from "@itonox/notes";

export type NoteChanges = { upserts: Note[]; removed: string[] };
export type Preferences = Record<string, unknown>;
