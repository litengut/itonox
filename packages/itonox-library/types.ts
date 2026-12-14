import type { Note } from "@itonox/notes";

export type NoteChanges = { upserts: Note[]; removed: string[] };
export type Preferences = Record<string, unknown>;
/** A component as stored: its source and the raw text of `component.json`. */
export type StoredComponent = { name: string; source: string; json: string };
import type { Category } from "@itonox/properties/sidebarModel";
import type { TagGroup } from "@itonox/properties/tagGroups";
export type PropertyMigration = {
  config: PropertyConfig;
  notes: (Pick<Note, "id" | "kind" | "properties"> & { tags?: string[]; previousProperties?: Note["properties"] })[];
};
export type PropertyConfig = {
  version: 2;
  definitions: import("@itonox/properties/types").PropertyDefinition[];
  categories: Category[];
  hiddenOverviewTags: string[];
  groups?: TagGroup[];
};
