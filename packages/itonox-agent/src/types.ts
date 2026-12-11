import type { PromptEffort, PromptModel } from "./models";

export type AgentStep = {
  id: string;
  kind: "tool" | "reasoning" | "plan" | "command" | "error";
  label: string;
  detail?: string;
  status: "running" | "done" | "failed";
  items?: { text: string; completed: boolean }[];
};

export type AgentAttachment =
  | { name: string; text: string }
  | { name: string; mediaType: string; data: string };

export type ToolReply = { id: string; result?: unknown; error?: string };
export type AgentRequest = {
  prompt: string;
  attachments?: AgentAttachment[];
  effort?: PromptEffort;
  model?: PromptModel;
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
/** A note as sent to the indexer (see `indexInput` in the app). */
export type IndexInput = {
  id: string;
  fingerprint: string;
  title: string;
  body: string;
};
