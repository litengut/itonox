import type { AgentAttachment } from "@itonox/agent";
import type { PromptEffort, PromptModel } from "@itonox/agent/models";
import type { AgentStep, Conversation } from "@itonox/agent/chat";

export type PromptAttachment = AgentAttachment;

export type PromptSubmission = {
  text: string;
  attachments: PromptAttachment[];
  effort: PromptEffort;
  model?: PromptModel;
};

export type LiveTurn = { chatId: string; steps: AgentStep[]; text: string };

/** An earlier Claude sidebar chat, kept so it can be reopened. */
export type SavedChat = {
  id: string;
  title: string;
  /** When its last message was sent. */
  updated: number;
  conversation: Conversation;
};

export type IndexLogEntry = {
  id: string;
  at: number;
  kind?: "index" | "chat";
  auto: boolean;
  model: string;
  durationMs: number;
  error?: string;
  prompt?: string;
  stopped?: boolean;
  actions?: number;
  tokens?: number;
  notes: {
    id: string;
    title: string;
    description?: string;
    added: string[];
    skipped?: boolean;
  }[];
};
