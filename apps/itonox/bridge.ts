import type { ToolCall } from "./agent";
import type { CompileRequest, CompileResult } from "./interactive/compile";
import type { OneNoteBridge } from "./onenote/types";
import type { SpacesState } from "./src/app/spaces";
import type { PromptSubmission } from "./src/app/types";
import type { AgentStep, indexInput, Note } from "./src/notes";
import type { Category } from "./src/sidebarModel";
import type { DataTagSetting } from "./src/tags/dataTags";
import type { TagGroup } from "./src/tags/tagGroups";

export type GitSettings = { remote: string; branch: string };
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
export type TagsConfig = {
  categories: Category[];
  hiddenOverviewTags: string[];
  dataTags?: DataTagSetting[];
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
  /** What the user is looking at, prepended to the prompt for Claude. */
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
  loadTags: () => Promise<string | null>;
  saveTags: (tags: TagsConfig) => Promise<void>;
  loadPreferencesSync: () => Preferences | null;
  savePreferences: (prefs: Preferences) => Promise<void>;
  gitSettings: () => Promise<GitSettings>;
  configureGit: (settings: GitSettings) => Promise<GitSettings>;
  syncGit: () => Promise<{
    notes: Note[];
    spaces: string | null;
    tags: string | null;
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
