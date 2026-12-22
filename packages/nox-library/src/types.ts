import type { Note } from "@nox/core/notes/types";
import type { SpacesState } from "@nox/core/spaces";
import type { PropertyConfig } from "./propertiesFile";

export type {
  NoteChanges,
  NoteMigrationResult,
  Preferences,
} from "@nox/core/storage";
export type PropertyMigration = {
  config: PropertyConfig;
  notes: (Pick<Note, "id" | "properties"> & {
    kind: string;
    previousProperties?: Note["properties"];
  })[];
};
export type { PropertyConfig, SpacesState };
