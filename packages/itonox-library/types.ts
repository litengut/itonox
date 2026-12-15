import type { Note } from "@itonox/core/notes/types";

export type NoteChanges = { upserts: Note[]; removed: string[] };
export type Preferences = Record<string, unknown>;
export type PropertyMigration = {
  config: PropertyConfig;
  notes: (Pick<Note, "id" | "properties"> & {
    kind: string;
    previousProperties?: Note["properties"];
  })[];
};
import type { PropertyConfig } from "./propertiesFile";
export type { PropertyConfig };
