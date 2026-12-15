import type { Note } from "@itonox/core/notes/types";
import type { SpacesState } from "@itonox/core/spaces";
import type { PropertyConfig } from "./propertiesFile";

export type NoteChanges = { upserts: Note[]; removed: string[] };
export type Preferences = Record<string, unknown>;
export type PropertyMigration = {
  config: PropertyConfig;
  notes: (Pick<Note, "id" | "properties"> & {
    kind: string;
    previousProperties?: Note["properties"];
  })[];
};
export type { PropertyConfig, SpacesState };
