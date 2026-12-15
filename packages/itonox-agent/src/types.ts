import type { PromptEffort, PromptModel } from "./models";

import type { AgentStep } from "@itonox/notes";
export type { AgentStep };

/** A tool as the main process receives it: texts plus the schema as JSON Schema. */
export type AgentToolSpec = {
  name: string;
  description: string;
  /** Past-tense step label, e.g. "Created note". */
  label: string;
  /** Arguments shown next to the label: the first string one, else counts of the list ones. */
  detail?: readonly string[];
  inputSchema: Record<string, unknown>;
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
  /** The tools the app offers the agent, with JSON Schemas (see `agentToolSpecs`). */
  tools?: AgentToolSpec[];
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
  kind: import("@itonox/notes").Note["kind"];
  id: string;
  fingerprint: string;
  title: string;
  body: string;
};
