import type { HostClient } from "@nox/core/hostClient";
import { z } from "zod";
import { modelProvider, type EffortLevel } from "./models";
import { extractJson } from "./json";
import { runOllamaChat } from "./ollama";
import {
  indexChatId,
  runParsed,
  type AgentRuntime,
  type BinaryAttachment,
} from "./runner";
import type { AgentEvent, AgentUsage } from "./types";

/** Model ids for a local Ollama model: `ollama:<name>`, e.g. `ollama:gemma4:e4b`. */
export const ollamaPrefix = "ollama:";

/**
 * A one-off request: a system prompt and one user message, no tools, no chat
 * history. `model` is a catalog model (`promptModels`), run through its
 * provider's CLI, or `ollama:<name>` for a local Ollama model.
 */
export type GenerateRequest = {
  system: string;
  prompt: string;
  model: string;
  effort?: EffortLevel;
  /** Images (and, for Claude, PDFs) sent with the prompt. */
  attachments?: BinaryAttachment[];
  /** Let cloud models use their built-in web search and fetch. */
  webSearch?: boolean;
  /** Ask Ollama for JSON output (cloud models follow the system prompt). */
  json?: boolean;
  /** Base URL of the Ollama server, for `ollama:` models. */
  ollamaUrl?: string;
};

export type GenerateOptions = {
  signal: AbortSignal;
  /** Streamed steps and text, for progress UI. */
  onEvent?: (event: Omit<AgentEvent, "chatId">) => void;
  /** The window that started the run (lets the provider tie the run to it). */
  client?: HostClient;
  /** Where the provider's command-line tool runs. */
  runtime: AgentRuntime;
};

export type GenerateResult = { text: string; usage?: AgentUsage };

/** Runs a one-off prompt on any model and returns its reply text. */
export async function generate(
  request: GenerateRequest,
  { signal, onEvent, client, runtime }: GenerateOptions,
): Promise<GenerateResult> {
  if (request.model.startsWith(ollamaPrefix)) {
    return runOllamaChat({
      baseUrl: request.ollamaUrl,
      model: request.model.slice(ollamaPrefix.length),
      system: request.system,
      prompt: request.prompt,
      imagesBase64: request.attachments
        ?.filter((file) => file.mediaType.startsWith("image/"))
        .map((file) => file.data),
      formatJson: request.json,
      signal,
      onStream: onEvent && ((_, text) => onEvent({ text })),
    });
  }
  const { text, usage } = await runParsed(
    client,
    {
      prompt: request.prompt,
      promptText: request.prompt,
      textAttachments: [],
      binaryAttachments: request.attachments ?? [],
      reasoning: request.effort ?? "low",
      model: request.model,
      provider: modelProvider(request.model),
      chatId: indexChatId,
      instructions: request.system,
      oneShot: true,
      tools: [],
      webSearch: request.webSearch,
      onEvent,
    },
    signal,
    runtime,
  );
  return { text, usage };
}

/** Like `generate`, but parses the reply as JSON with `schema`; throws when it doesn't match. */
export async function generateJson<T>(
  request: GenerateRequest,
  schema: z.ZodType<T>,
  options: GenerateOptions,
): Promise<{ value: T; usage?: AgentUsage }> {
  const { text, usage } = await generate({ json: true, ...request }, options);
  const parsed = schema.safeParse(extractJson(text));
  if (!parsed.success)
    throw new Error(`${request.model} returned an unexpected reply: ${z.prettifyError(parsed.error)}`);
  return { value: parsed.data, usage };
}

export { extractJson };
