import { assembleNote, type Note } from "@itonox/core/notes";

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

export const activityTabId = "itonox:ai-activity";
/** Full-screen Claude: the library chat, shown as a tab. */
export const claudeTabId = "itonox:claude";

/** Note-shaped stubs for the app pages shown as tabs (they are not in the library). */
const pageStub = (id: string, title: string): Note =>
  assembleNote(id, { title, kind: "markdown", created: 0, modified: 0 }, { text: "" });
export const activityTab = pageStub(activityTabId, "AI activity");
export const claudeTab = pageStub(claudeTabId, "Claude");

/** Tabs that show an app page instead of a note. */
export const isPageTab = (id: string | null | undefined) =>
  id === activityTabId || id === claudeTabId;
