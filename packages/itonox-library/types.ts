import type { Note } from "@itonox/notes";

export type NoteChanges = { upserts: Note[]; removed: string[] };
export type Preferences = Record<string, unknown>;
export type PropertyMigration = {
  config: PropertyConfig;
  notes: (Pick<Note, "id" | "kind" | "properties"> & { previousProperties?: Note["properties"] })[];
};
import type { PropertyConfig } from "./propertiesFile";
export type { PropertyConfig };
