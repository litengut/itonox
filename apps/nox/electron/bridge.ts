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
import type { SpacesState } from "@itonox/core/spaces";
import type { indexInput } from "@itonox/agent/aiIndex";
import type { Note } from "@itonox/core/notes";
import type {
  NoteChanges,
  NoteMigrationResult,
  Preferences,
} from "@itonox/library/types";
export type { NoteChanges, NoteMigrationResult, Preferences };
import type { PropertyConfig, PropertyMigration } from "@itonox/library/types";
import type { RendererLogEntry } from "@itonox/core/logFormat";
import type {
  SemanticBridge,
  SemanticDownloadProgress,
  SemanticEmbedItem,
  SemanticHit,
  SemanticPlanEntry,
  SemanticSearchOptions,
  SemanticStatus,
} from "@itonox/query/semantic";
export type {
  SemanticBridge,
  SemanticDownloadProgress,
  SemanticEmbedItem,
  SemanticHit,
  SemanticPlanEntry,
  SemanticSearchOptions,
  SemanticStatus,
};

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
  /** Bundled Nox handbook and UI SDK documentation. */
  docs: (topic?: string, query?: string) => Promise<unknown>;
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

export type WindowOrigin = { x: number; y: number; scale: number };

export interface ItonoxBridge {
  load: () => Promise<Note[]>;
  migrateNotes: () => Promise<NoteMigrationResult>;
  save: (notes: Note[]) => Promise<void>;
  saveChanges: (changes: NoteChanges) => Promise<void>;
  loadSpaces: () => Promise<SpacesState | null>;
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
  interactive: InteractiveBridge;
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
    /** The chat's selected model; indexing uses its provider's cheap model. */
    model?: string,
  ) => Promise<IndexEntry[]>;
  onTool: (listener: (call: ToolCall) => void) => () => void;
  reply: (reply: ToolReply) => void;
  /** macOS: show or hide the traffic lights. */
  setWindowButtonsVisible: (visible: boolean) => void;
  /**
   * Offset of the wallpaper's corner from the window's in screen points
   * (non-zero only while maximized), and the display's pixels per point.
   */
  windowOrigin: () => Promise<WindowOrigin>;
  onWindowOrigin: (listener: (origin: WindowOrigin) => void) => () => void;
  /** Writes one line to the app log file (use src/app/log.ts, not this). */
  log: (entry: RendererLogEntry) => void;
  /** Local semantic search (EmbeddingGemma 2 via llama.cpp). */
  semantic: SemanticBridge;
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
