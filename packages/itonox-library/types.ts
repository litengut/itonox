import type { Note } from "@itonox/notes";

export type NoteChanges = { upserts: Note[]; removed: string[] };
export type Preferences = Record<string, unknown>;
export type PropertyMigration = {
  config: PropertyConfig;
  notes: (Pick<Note, "id" | "kind" | "properties"> & { previousProperties?: Note["properties"] })[];
};
export type PropertyConfig = {
  version: 2;
  definitions: import("@itonox/properties/types").PropertyDefinition[];
  hiddenOverviewTags: string[];
  /** One-time library migrations already applied (so they never run again). */
  migrated?: string[];
};
