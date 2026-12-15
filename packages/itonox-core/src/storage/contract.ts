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

/** What core needs from the notes library (implemented by `@itonox/library`). */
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
