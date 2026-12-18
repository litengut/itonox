import type { PromptEffort, PromptModel } from "./models";

/** One step of an agent turn (tool call, reasoning, plan…), saved with chat messages. */
export type AgentStep = {
  id: string;
  kind: "tool" | "reasoning" | "plan" | "command" | "error";
  label: string;
  detail?: string;
  status: "running" | "done" | "failed";
  items?: { text: string; completed: boolean }[];
};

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

export type ToolCall = { id: string; chatId: string; name: string; args: unknown };
export type CallTool = (name: string, args: unknown) => Promise<unknown>;
export type ToolReply = { id: string; result?: unknown; error?: string };

export type AgentAttachment =
  | { name: string; text: string }
  | { name: string; mediaType: string; data: string };

export type AgentRequest = {
  prompt: string;
  attachments?: AgentAttachment[];
  effort?: PromptEffort;
  model?: PromptModel;
  threadId?: string;
  /** The conversation: a note ID, or the library-wide chat ID. */
  chatId: string;
  /** What the user is looking at, prepended to the prompt. */
  context?: string;
  /** The tools the app offers the agent, with JSON Schemas. */
  tools?: AgentToolSpec[];
};

export type AgentUsage = { input: number; output: number };
export type AgentEvent = {
  chatId: string;
  step?: AgentStep;
  text?: string;
  usage?: AgentUsage;
};
