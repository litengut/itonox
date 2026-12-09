import type { ToolCall } from "./agent";
import type { OneNoteBridge } from "./onenote/types";
import type { PromptSubmission } from "./src/components/ui/prompt-input";
import type { AgentStep, indexInput, Note } from "./src/notes";

export type GitSettings = { remote: string; branch: string };
export type NoteChanges = { upserts: Note[]; removed: string[] };
export type ToolReply = { id: string; result?: unknown; error?: string };
export type AgentRequest = {
  prompt: string;
  attachments?: PromptSubmission["attachments"];
  effort?: PromptSubmission["effort"];
  model?: PromptSubmission["model"];
  threadId?: string;
  noteId: string;
};

export type AgentUsage = { input: number; output: number };
export type AgentEvent = {
  noteId: string;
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

export interface ItonoxBridge {
  /** Git branch of the running checkout; unset in packaged builds. */
  branch?: string;
  load: () => Promise<Note[]>;
  save: (notes: Note[]) => Promise<void>;
  saveChanges: (changes: NoteChanges) => Promise<void>;
  gitSettings: () => Promise<GitSettings>;
  configureGit: (settings: GitSettings) => Promise<GitSettings>;
  syncGit: () => Promise<{ notes: Note[]; message: string }>;
  publishDrawing: (
    sectionPath: string,
    png: ArrayBuffer,
  ) => Promise<{ name: string; href: string }>;
  oneNote: OneNoteBridge;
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
}

declare global {
  interface Window {
    itonox: ItonoxBridge;
  }
}
