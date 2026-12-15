import { pageTab } from "@itonox/core/spaces";

/** One step of an agent turn (tool call, reasoning, plan…), saved with chat messages. */
export type AgentStep = {
  id: string;
  kind: "tool" | "reasoning" | "plan" | "command" | "error";
  label: string;
  detail?: string;
  status: "running" | "done" | "failed";
  items?: { text: string; completed: boolean }[];
};

export type ChatMessage = {
  /** "Codex" is the assistant role kept from saved conversations. */
  role: "You" | "Codex" | "Status";
  text: string;
  createdAt?: number;
  elapsedMs?: number;
  /** Legacy step labels from before streamed steps. */
  actions?: string[];
  steps?: AgentStep[];
  tokens?: number;
  attachmentNames?: string[];
};

export type Conversation = {
  threadId?: string;
  messages: ChatMessage[];
  /** IDs of notes the chat touched: open when prompted, or used by a tool. */
  notes?: string[];
};

/** The Claude chat shown when no note is open; it works across the library. */
export const libraryChatId = "itonox:library-chat";

/** Page ids contributed to `points.pages` by `@itonox/agent`. */
export const claudePageId = "claude";
export const activityPageId = "ai-activity";

/** Serialized tab keys for the agent's pages. */
export const claudeTabKey = pageTab(claudePageId);
export const activityTabKey = pageTab(activityPageId);
