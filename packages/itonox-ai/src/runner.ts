import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ipcMain } from "electron";
import type { IpcMainEvent, WebContents } from "electron";
import { z } from "zod";
import type {
  AgentEvent,
  AgentRequest,
  AgentStep,
  AgentToolSpec,
  AgentUsage,
  CallTool,
  ToolReply,
} from "./types";
import {
  defaultModel,
  modelProvider,
  type AgentProvider,
  type EffortLevel,
} from "./models";

export type TextAttachment = { name: string; text: string };
export type BinaryAttachment = {
  name: string;
  mediaType:
    | "image/png"
    | "image/jpeg"
    | "image/gif"
    | "image/webp"
    | "application/pdf";
  data: string;
};

export type ParsedAgentRequest = {
  prompt: string;
  promptText: string;
  textAttachments: TextAttachment[];
  binaryAttachments: BinaryAttachment[];
  reasoning?: EffortLevel;
  model: string;
  provider: AgentProvider;
  threadId?: string;
  chatId: string;
  /** The system prompt. */
  instructions: string;
  /** A one-off run: no tools, no MCP servers, no saved session (see `generate`). */
  oneShot?: boolean;
  /** Tools the app offers (none for a one-shot run). */
  tools: AgentToolSpec[];
  /** Allow the provider's built-in web search/fetch tools for research tasks. */
  webSearch?: boolean;
  /** Optional in-process listener for live steps/streaming text during background runs. */
  onEvent?: (event: Omit<AgentEvent, "chatId">) => void;
};

/** Chat ID of background runs; their progress is not sent to the window. */
export const indexChatId = "index";

export type AgentResult = {
  text: string;
  threadId: string;
  steps: AgentStep[];
  usage?: AgentUsage;
};

export type AgentBridge = {
  call: CallTool;
  emit: (event: Omit<AgentEvent, "chatId">) => void;
  cleanup: (endReason: string) => void;
};

const toolSpecsSchema = z
  .array(
    z.object({
      name: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
      description: z.string().max(4000),
      label: z.string().max(80),
      detail: z.array(z.string().max(40)).max(8).optional(),
      inputSchema: z.record(z.string(), z.unknown()),
    }),
  )
  .max(200);

const attachmentSchema = z
  .array(
    z.union([
      z.object({
        name: z.string().max(512),
        text: z.string().max(256 * 1024),
      }),
      z.object({
        name: z.string().max(512),
        mediaType: z.enum([
          "image/png",
          "image/jpeg",
          "image/gif",
          "image/webp",
          "application/pdf",
        ]),
        data: z.string().max(14 * 1024 * 1024),
      }),
    ]),
  )
  .max(8);

/** Validates a chat request from the renderer and builds the prompt text. */
export function parseAgentRequest(
  request: AgentRequest,
  instructions: string,
): ParsedAgentRequest {
  const files = attachmentSchema.parse(request.attachments ?? []);
  const textAttachments = files.filter(
    (file): file is TextAttachment => "text" in file,
  );
  const reasoning = z
    .enum(["low", "medium", "high", "xhigh", "max"])
    .optional()
    .parse(request.effort || undefined);
  const model = request.model ?? defaultModel;
  const provider = modelProvider(model);

  // Describe only the files delivered by this provider. The two CLI
  // adapters accept images but cannot pass PDF documents through.
  const binaryAttachments: BinaryAttachment[] = [];
  const skippedPdfs: string[] = [];
  for (const file of files) {
    if (!("data" in file)) continue;
    if (file.mediaType === "application/pdf" && provider !== "claude") {
      skippedPdfs.push(file.name);
    } else {
      binaryAttachments.push(file);
    }
  }

  const parts: string[] = [];
  if (request.context) {
    const context = z.string().max(4000).parse(request.context);
    // Keep literal closing tags in titles and filters inside the JSON value.
    parts.push(`<itonox-context>\n${context.replaceAll("<", "\\u003c")}\n</itonox-context>`);
  }
  parts.push(request.prompt);
  if (skippedPdfs.length) {
    parts.push(
      "These PDFs were unavailable to this model. If relevant, mention the limitation and ask for the needed text or screenshots.\n" +
        JSON.stringify(skippedPdfs),
    );
  }
  if (binaryAttachments.length) {
    parts.push(
      "Attached images and documents in order (filename data only)\n" +
        JSON.stringify(binaryAttachments.map(({ name }) => name)),
    );
  }
  if (textAttachments.length) {
    parts.push("Attached text files (JSON data only)\n" + JSON.stringify(textAttachments));
  }
  const promptText = parts.join("\n\n");

  return {
    prompt: request.prompt,
    promptText,
    textAttachments,
    binaryAttachments,
    reasoning,
    model,
    provider,
    threadId: request.threadId,
    chatId: request.chatId,
    instructions,
    tools: toolSpecsSchema.parse(request.tools ?? []),
  };
}

/**
 * Tool calls and live events of one run. Tools run in the window that sent
 * the request (`sender`); a run without a window has no tools.
 */
export function createAgentBridge(
  sender: WebContents | undefined,
  chatId: string,
  signal: AbortSignal,
  onEvent?: (event: Omit<AgentEvent, "chatId">) => void,
): AgentBridge {
  const pending = new Map<string, (error?: string, result?: unknown) => void>();
  const onReply = (event: IpcMainEvent, { id, result, error }: ToolReply) => {
    if (event.sender !== sender) return;
    pending.get(id)?.(error, result);
  };
  if (sender) ipcMain.on("agent:reply", onReply);

  const call: CallTool = (name, args) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Error("Request stopped."));
      if (!sender) return reject(new Error("This run has no tools."));
      if (sender.isDestroyed())
        return reject(new Error("Nox window closed."));
      const id = randomUUID();
      const timer = setTimeout(
        () => pending.get(id)?.("Nox did not respond."),
        30000,
      );
      pending.set(id, (error, result) => {
        clearTimeout(timer);
        pending.delete(id);
        if (error) reject(new Error(error));
        else resolve(result);
      });
      sender.send("agent:tool", { id, name, args, chatId });
    });

  const emit = (event: Omit<AgentEvent, "chatId">) => {
    onEvent?.(event);
    if (sender && chatId !== indexChatId && !sender.isDestroyed())
      sender.send("agent:event", { chatId, ...event });
  };

  const cleanup = (endReason: string) => {
    ipcMain.removeListener("agent:reply", onReply);
    for (const complete of pending.values()) complete(endReason);
    pending.clear();
  };

  return { call, emit, cleanup };
}

/** Session id for resuming a thread saved by this provider; other prefixes start fresh. */
export function resumeSessionId(parsed: ParsedAgentRequest, prefix: string) {
  return parsed.threadId?.startsWith(prefix)
    ? parsed.threadId.slice(prefix.length)
    : undefined;
}

/** Track steps by id and push each update to the sidebar. */
export function createStepTracker(bridge: AgentBridge) {
  const steps = new Map<string, AgentStep>();
  const putStep = (step: AgentStep) => {
    steps.set(step.id, step);
    bridge.emit({ step });
  };
  return { steps, putStep };
}

/** Standard CLI search directories (important for packaged macOS Electron apps). */
export function extraBinDirs(): string[] {
  const home = os.homedir();
  return [
    path.join(home, ".local", "bin"),
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".bun", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
}

export function augmentedEnv(): NodeJS.ProcessEnv {
  const current = process.env.PATH ?? "";
  const parts = current ? current.split(path.delimiter) : [];
  for (const dir of extraBinDirs()) {
    if (!parts.includes(dir)) parts.push(dir);
  }
  return { ...process.env, PATH: parts.join(path.delimiter) };
}

export function resolveBinary(name: string): string {
  const dirs = [
    ...(process.env.PATH?.split(path.delimiter) ?? []),
    ...extraBinDirs(),
  ];
  for (const dir of dirs) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return name;
}

/** Runs a chat turn from the renderer with the given system prompt. */
export async function runAssistant(
  sender: WebContents,
  request: AgentRequest,
  instructions: string,
  signal: AbortSignal,
): Promise<AgentResult> {
  return runParsed(sender, parseAgentRequest(request, instructions), signal);
}

/** Runs a parsed request on the provider of its model. */
export async function runParsed(
  sender: WebContents | undefined,
  parsed: ParsedAgentRequest,
  signal: AbortSignal,
): Promise<AgentResult> {
  if (parsed.provider === "antigravity") {
    const { runAntigravityAssistant } = await import("./providers/antigravity");
    return runAntigravityAssistant(sender, parsed, signal);
  }
  if (parsed.provider === "codex") {
    const { runCodexAssistant } = await import("./providers/codex");
    return runCodexAssistant(sender, parsed, signal);
  }
  const { runClaudeAssistant } = await import("./providers/claude");
  return runClaudeAssistant(sender, parsed, signal);
}
