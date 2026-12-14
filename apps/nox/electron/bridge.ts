import type {
  AgentEvent,
  AgentRequest,
  AgentStep,
  AgentUsage,
  IndexEntry,
  ToolCall,
  ToolReply,
} from "@itonox/agent";
import type {
  CompileRequest,
  CompileResult,
} from "@itonox/interactive/compile";
import type { OneNoteBridge } from "@itonox/ext-onenote/types";
import type { SpacesState } from "@itonox/core/spaces";
import type { indexInput, Note } from "@itonox/notes";
import type {
  NoteChanges,
  Preferences,
  StoredComponent,
} from "@itonox/library/types";
export type { NoteChanges, Preferences, StoredComponent };
import type { PropertyConfig, PropertyMigration } from "@itonox/library/types";
import type { RendererLogEntry } from "@itonox/core/logFormat";

export type LibraryFolderChange =
  | { canceled: true }
  | { canceled: false; path: string; result: "moved" | "opened" | "unchanged" };
export type { AgentEvent, AgentRequest, AgentUsage, IndexEntry, ToolReply };

export type CaptureRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Main-process services for interactive notes. */
export interface InteractiveBridge {
  /** Compiles `index.jsx` into a factory module and its Tailwind CSS. */
  compile: (request: CompileRequest) => Promise<CompileResult>;
  /** Writes `assets/<name>` and returns the folder's asset names. */
  writeAsset: (
    noteId: string,
    name: string,
    data: Uint8Array,
  ) => Promise<string[]>;
  removeAsset: (noteId: string, name: string) => Promise<string[]>;
  /** The ui-sdk docs bundled with `@ui-sdk/solid` (see packages/itonox-interactive/src/docs.ts). */
  docs: (topic?: string) => Promise<unknown>;
  /** A PNG (base64) of part of the window, in CSS pixels. */
  capture: (rect: CaptureRect) => Promise<string>;
}

export interface ExtensionBridge {
  invoke: (id: string, method: string, ...args: unknown[]) => Promise<unknown>;
  on: (
    id: string,
    event: string,
    listener: (payload: unknown) => void,
  ) => () => void;
}

/** The component library's files (`notes/components/<Name>/`). */
export interface ComponentsBridge {
  load: () => Promise<StoredComponent[]>;
  save: (component: StoredComponent) => Promise<void>;
  remove: (name: string) => Promise<void>;
}

export interface ItonoxBridge {
  load: () => Promise<Note[]>;
  save: (notes: Note[]) => Promise<void>;
  saveChanges: (changes: NoteChanges) => Promise<void>;
  loadSpaces: () => Promise<string | null>;
  saveSpaces: (spaces: SpacesState) => Promise<void>;
  migrateProperties: (migration: PropertyMigration) => Promise<void>;
  loadPropertyConfig: () => Promise<string | null>;
  savePropertyConfig: (config: PropertyConfig) => Promise<void>;
  loadPreferencesSync: () => Preferences | null;
  savePreferences: (prefs: Preferences) => Promise<void>;
  /** Absolute path of the folder holding the notes library. */
  libraryFolder: () => Promise<string>;
  /** Asks for a new notes folder and moves (or opens) the library there. */
  chooseLibraryFolder: () => Promise<LibraryFolderChange>;
  revealLibraryFolder: () => Promise<string>;
  publishDrawing: (
    sectionPath: string,
    png: ArrayBuffer,
  ) => Promise<{ name: string; href: string }>;
  oneNote: OneNoteBridge;
  interactive: InteractiveBridge;
  components: ComponentsBridge;
  /** Built-in extensions' main-process handlers and events (`ext:<id>:<name>`). */
  ext: ExtensionBridge;
  agent: (
    request: AgentRequest,
  ) => Promise<
    | { text: string; threadId: string; steps: AgentStep[]; usage?: AgentUsage }
    | { stopped: true }
  >;
  onAgentEvent: (listener: (event: AgentEvent) => void) => () => void;
  stopAgent: () => void;
  index: (
    notes: ReturnType<typeof indexInput>[],
    vocabulary: string[],
  ) => Promise<IndexEntry[]>;
  onTool: (listener: (call: ToolCall) => void) => () => void;
  reply: (reply: ToolReply) => void;
  /** macOS: show or hide the traffic lights. */
  setWindowButtonsVisible: (visible: boolean) => void;
  /** Writes one line to the app log file (use src/app/log.ts, not this). */
  log: (entry: RendererLogEntry) => void;
  /** Shows the app log file in Finder; resolves to its path. */
  revealLogs: () => Promise<string>;
}

declare global {
  interface Window {
    /**
     * Returns the bridge on the first call and null after that. The app
     * claims it at startup (src/app/bridge.ts).
     */
    itonoxClaim?: () => ItonoxBridge | null;
  }
}
