import type { ToolCall } from "./agent";
import type { OneNoteBridge } from "./onenote/types";
import type { PromptSubmission } from "./src/components/ui/prompt-input";
import type { indexInput, Note } from "./src/notes";

export type GitSettings = { remote: string; branch: string };
export type NoteChanges = { upserts: Note[]; removed: string[] };
export type ToolReply = { id: string; result?: unknown; error?: string };
export type AgentRequest = {
  prompt: string;
  attachments?: PromptSubmission["attachments"];
  effort?: PromptSubmission["effort"];
  threadId?: string;
  noteId: string;
};

export interface ItonoxBridge {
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
  ) => Promise<{ text: string; threadId: string } | { stopped: true }>;
  stopAgent: () => void;
  index: (
    notes: ReturnType<typeof indexInput>[],
  ) => Promise<{ id: string; terms: string; summary: string }[]>;
  onTool: (listener: (call: ToolCall) => void) => () => void;
  reply: (reply: ToolReply) => void;
}

declare global {
  interface Window {
    itonox: ItonoxBridge;
  }
}
