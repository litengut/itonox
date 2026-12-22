import type { Note, NoteId } from "../notes/types";
import type {
  CustomPropertyType,
  Json,
  Property,
} from "../properties/types";
import type { SpacesState } from "../spaces/types";

/** `properties.json` v3: user-defined properties only; the rest comes from code. */
export type PropertyConfig = {
  version: 3;
  properties: Omit<Property, "render">[];
  customTypes: CustomPropertyType[];
  hiddenOverviewTags: string[];
  migrated?: string[];
};

/** What core needs from the notes library (implemented by `@nox/library`). */
export type LibraryAdapter = {
  root: string;
  readNote: (id: NoteId) => Promise<Note | undefined>;
  writeNotes: (changes: { upserts: Note[]; removed: NoteId[] }) => Promise<void>;
  readSpaces: () => Promise<SpacesState>;
  writeSpaces: (state: SpacesState) => Promise<void>;
  readProperties: () => Promise<PropertyConfig>;
  writeProperties: (config: PropertyConfig) => Promise<void>;
  /** Raw files inside the library folder (paths relative to `root`). */
  files: {
    list: (dir: string) => Promise<string[]>;
    read: (path: string) => Promise<Uint8Array>;
    write: (path: string, data: Uint8Array) => Promise<void>;
    remove: (path: string) => Promise<void>;
    exists: (path: string) => Promise<boolean>;
  };
};

/** Key-value preferences; `undefined` removes the key. */
export type PreferenceStore = {
  /** Untrusted: narrow or parse the value. */
  get: (key: string) => unknown;
  set: (key: string, value: Json | undefined) => void;
};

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
