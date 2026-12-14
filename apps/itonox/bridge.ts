import type { ToolCall } from "./agent";
import type { CompileRequest, CompileResult } from "./interactive/compile";
import type { OneNoteBridge } from "./onenote/types";
import type { SpacesState } from "./src/app/spaces";
import type { PromptSubmission } from "./src/app/types";
import type { AgentStep, indexInput, Note } from "./src/notes";
import type { Category } from "./src/sidebarModel";
import type { TagGroup } from "./src/tags/tagGroups";
import type { RendererLogEntry } from "./src/app/logFormat";

export type GitRemote = { remote: string; branch: string };
export type GitSettings = GitRemote & {
  /** Commit note changes locally as you edit; Sync then only pushes. */
  autoCommit: boolean;
};
/** Where Git sync stands, for the settings page and the sync button. */
export type GitStatus = GitSettings & {
  /** When the last sync finished without error (ms since epoch). */
  lastSyncedAt: number | null;
  /** Error from the most recent sync attempt; null when it succeeded. */
  lastError: string | null;
  /** Notes changed locally since the last sync commit. */
  pending: number;
  /** Ids of those notes. */
  pendingIds: string[];
};
export type GitLogEntry = {
  hash: string;
  /** Commit time, ms since epoch. */
  at: number;
  author: string;
  subject: string;
  /** Whether the remote already has this commit. */
  synced: boolean;
};
export type GitTestResult = { branchExists: boolean; message: string };
export type LibraryFolderChange =
  | { canceled: true }
  | { canceled: false; path: string; result: "moved" | "opened" | "unchanged" };
export type PdfExportRequest = {
  html: string;
  filename: string;
  pageWidth: number;
  pageHeight: number;
  openAfterExport: boolean;
};
export type PdfExportResult =
  | { canceled: true }
  | { canceled: false; filePath: string };
export type NoteChanges = { upserts: Note[]; removed: string[] };
export type PropertyMigration = {
  config: PropertyConfig;
  notes: (Pick<Note, "id" | "kind" | "properties"> & { tags?: string[]; previousProperties?: Note["properties"] })[];
};
export type PropertyConfig = {
  version: 2;
  definitions: import("./src/properties/types").PropertyDefinition[];
  categories: Category[];
  hiddenOverviewTags: string[];
  groups?: TagGroup[];
};
export type Preferences = Record<string, unknown>;
export type ToolReply = { id: string; result?: unknown; error?: string };
export type AgentRequest = {
  prompt: string;
  attachments?: PromptSubmission["attachments"];
  effort?: PromptSubmission["effort"];
  model?: PromptSubmission["model"];
  threadId?: string;
  /** The conversation: a note ID, or the library-wide chat ID. */
  chatId: string;
  /** JSON snapshot of the view when the user sent the request. */
  context?: string;
};

export type AgentUsage = { input: number; output: number };
export type AgentEvent = {
  chatId: string;
  step?: AgentStep;
  text?: string;
  usage?: AgentUsage;
};
export type IndexEntry = {
  id: string;
  title?: string;
  terms: string;
  summary: string;
  description: string;
  tags: string[];
};

export type CaptureRect = { x: number; y: number; width: number; height: number };

/** Main-process services for interactive notes. */
export interface InteractiveBridge {
  /** Compiles `index.jsx` into a factory module and its Tailwind CSS. */
  compile: (request: CompileRequest) => Promise<CompileResult>;
  /** Writes `assets/<name>` and returns the folder's asset names. */
  writeAsset: (noteId: string, name: string, data: Uint8Array) => Promise<string[]>;
  removeAsset: (noteId: string, name: string) => Promise<string[]>;
  /** The ui-sdk docs bundled with `@ui-sdk/solid` (see interactive/docs.ts). */
  docs: (topic?: string) => Promise<unknown>;
  /** A PNG (base64) of part of the window, in CSS pixels. */
  capture: (rect: CaptureRect) => Promise<string>;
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
  gitSettings: () => Promise<GitSettings>;
  configureGit: (settings: GitSettings) => Promise<GitSettings>;
  gitStatus: () => Promise<GitStatus>;
  /** Recent commits, of one note when `noteId` is given. */
  gitLog: (options?: { noteId?: string; limit?: number }) => Promise<GitLogEntry[]>;
  /** Checks that the remote is reachable and whether the branch exists. */
  testGit: (settings: GitRemote) => Promise<GitTestResult>;
  /** Commits changed notes locally when automatic commits are on. */
  autoCommitGit: () => Promise<number>;
  /** Absolute path of the folder holding the notes library. */
  libraryFolder: () => Promise<string>;
  /** Asks for a new notes folder and moves (or opens) the library there. */
  chooseLibraryFolder: () => Promise<LibraryFolderChange>;
  revealLibraryFolder: () => Promise<string>;
  syncGit: () => Promise<{
    notes: Note[];
    spaces: string | null;
    propertyConfig: string | null;
    message: string;
  }>;
  publishDrawing: (
    sectionPath: string,
    png: ArrayBuffer,
  ) => Promise<{ name: string; href: string }>;
  exportPdf: (request: PdfExportRequest) => Promise<PdfExportResult>;
  oneNote: OneNoteBridge;
  interactive: InteractiveBridge;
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
