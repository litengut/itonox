import type {
  AgentEvent,
  AgentRequest,
  AgentStep,
  AgentUsage,
  IndexEntry,
  ToolCall,
  ToolReply,
} from "@nox/agent";
import type {
  CompileRequest,
  CompileResult,
} from "@nox/interactive/compile";
import type { SpacesState } from "@nox/core/spaces";
import type { indexInput } from "@nox/agent/aiIndex";
import type { Note } from "@nox/core/notes";
import type {
  NoteChanges,
  NoteMigrationResult,
  Preferences,
} from "@nox/library/types";
export type { NoteChanges, NoteMigrationResult, Preferences };
import type { PropertyConfig, PropertyMigration } from "@nox/library/types";
import type { RendererLogEntry } from "@nox/core/logFormat";
import type {
  SemanticBridge,
  SemanticDownloadProgress,
  SemanticEmbedItem,
  SemanticHit,
  SemanticPlanEntry,
  SemanticSearchOptions,
  SemanticStatus,
} from "@nox/query/semantic";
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

export interface NoxBridge {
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
  /** Writes one line to the app log file (use src/app/log.ts, not this). */
  log: (entry: RendererLogEntry) => void;
  /** Local semantic search (EmbeddingGemma 2 via llama.cpp). */
  semantic: SemanticBridge;
  /** Shows the app log file in Finder; resolves to its path. */
  revealLogs: () => Promise<string>;
}

/** The only preferences that boot.js reads before the app loads. */
export interface NoxBoot {
  appearance?: "light" | "dark";
  windowTint?: {
    h: number;
    c: number;
    h2?: number;
    c2?: number;
    h3?: number;
    c3?: number;
    l?: number;
    angle?: number;
    grain?: number;
  };
}

declare global {
  interface Window {
    /** Appearance and tint for the first paint (public/boot.js). */
    noxBoot?: NoxBoot;
    /**
     * Returns the bridge on the first call and null after that. The app
     * claims it at startup (src/app/bridge.ts).
     */
    noxClaim?: () => NoxBridge | null;
  }
}
