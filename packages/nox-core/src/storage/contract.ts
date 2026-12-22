import type { Note } from "../notes/types";
import type { SpacesState } from "../spaces/types";

/** Key-value preferences file (`preferences.json`). */
export type Preferences = Record<string, unknown>;

export type NoteChanges = { upserts: Note[]; removed: string[] };

export type NoteMigrationResult = {
  total: number;
  migrated: number;
  failed: number;
};

/**
 * `properties.json` as the library reads and writes it. Its entries are
 * validated by `@nox/library`, so the shape here is deliberately loose.
 */
export type PropertyConfigFile = {
  version: 3;
  properties: readonly object[];
  customTypes: readonly object[];
  hiddenOverviewTags: readonly string[];
  migrated?: readonly string[];
};

/** A property-config upgrade together with the notes whose properties change with it. */
export type PropertyMigration = {
  config: PropertyConfigFile;
  notes: (Pick<Note, "id" | "properties"> & {
    kind: string;
    previousProperties?: Note["properties"];
  })[];
};

/**
 * The main process's notes library: the files on disk (implemented by
 * `@nox/library`, handed to main extensions as `ext.library()`).
 */
export type NotesLibrary = {
  load(): Promise<Note[]>;
  migrateNotes(): Promise<NoteMigrationResult>;
  save(notes: Note[]): Promise<void>;
  saveChanges(changes: NoteChanges): Promise<void>;
  assetPath(id: string, name: string): string;
  writeAsset(id: string, name: string, data: Uint8Array): Promise<string[]>;
  removeAsset(id: string, name: string): Promise<string[]>;
  writeSharedAsset(data: Uint8Array, mimeType: string): Promise<string>;
  sharedAssetPath(name: string): string;
  loadSpaces(): Promise<SpacesState | null>;
  saveSpaces(spaces: SpacesState): Promise<void>;
  /** The raw `properties.json` text, or null when there is none. */
  loadPropertyConfig(): Promise<string | null>;
  savePropertyConfig(config: PropertyConfigFile): Promise<void>;
  migrateProperties(migration: PropertyMigration): Promise<void>;
  loadPreferencesSync(): Preferences | null;
  savePreferences(preferences: Preferences): Promise<void>;
  // For sync extensions working on the library's files (Git):
  repository: string;
  directory: string;
  assetsDir: string;
  fileOf(id: string): string;
  idOf(name: string): string;
  initialize(): Promise<void>;
  pruneAssets(): Promise<void>;
  referencedAssets(): Promise<{ names: Set<string>; complete: boolean }>;
};
