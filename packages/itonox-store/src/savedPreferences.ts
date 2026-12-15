import { z } from "zod";
import type { IndexLogEntry, SavedChat } from "@itonox/agent/ui/types";
import type { Conversation } from "@itonox/agent/chat";

/** Schemas for what the preferences hold (untrusted: written by older versions or by hand). */

const stepSchema = z.object({
  id: z.string(),
  kind: z.enum(["tool", "reasoning", "plan", "command", "error"]),
  label: z.string(),
  detail: z.string().optional(),
  status: z.enum(["running", "done", "failed"]),
  items: z.array(z.object({ text: z.string(), completed: z.boolean() })).optional(),
});

const messageSchema = z.object({
  role: z.enum(["You", "Codex", "Status"]),
  text: z.string(),
  createdAt: z.number().optional(),
  elapsedMs: z.number().optional(),
  actions: z.array(z.string()).optional(),
  steps: z.array(stepSchema).optional(),
  tokens: z.number().optional(),
  attachmentNames: z.array(z.string()).optional(),
});

const conversationSchema = z.object({
  threadId: z.string().optional(),
  messages: z.array(messageSchema),
  notes: z.array(z.string()).optional(),
});

const savedChatSchema = z.object({
  id: z.string(),
  title: z.string(),
  updated: z.number(),
  conversation: conversationSchema,
});

const indexLogEntrySchema = z.object({
  id: z.string(),
  at: z.number(),
  kind: z.enum(["index", "chat"]).optional(),
  auto: z.boolean(),
  model: z.string(),
  durationMs: z.number(),
  error: z.string().optional(),
  prompt: z.string().optional(),
  stopped: z.boolean().optional(),
  actions: z.number().optional(),
  tokens: z.number().optional(),
  notes: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string().optional(),
      added: z.array(z.string()),
      skipped: z.boolean().optional(),
    }),
  ),
});

export function parseConversation(raw: unknown): Conversation | undefined {
  const result = conversationSchema.safeParse(raw);
  return result.success ? result.data : undefined;
}

export function parseSavedChats(raw: unknown): SavedChat[] {
  const result = z.array(savedChatSchema).safeParse(raw);
  return result.success ? result.data : [];
}

export function parseIndexLog(raw: unknown): IndexLogEntry[] {
  const result = z.array(indexLogEntrySchema).safeParse(raw);
  return result.success ? result.data : [];
}
