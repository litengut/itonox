import { isRecord } from "@itonox/core/guards";

const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed : DEFAULT_OLLAMA_URL;
}

/** Query local Ollama for installed models (returns reachable status + model names). */
export async function listOllamaModels(
  baseUrl = DEFAULT_OLLAMA_URL,
  timeoutMs = 2500,
): Promise<{ reachable: boolean; models: string[] }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${normalizeBaseUrl(baseUrl)}/api/tags`, {
      signal: controller.signal,
    });
    if (!response.ok) return { reachable: false, models: [] };
    const data: unknown = await response.json();
    const rawModels = isRecord(data) && Array.isArray(data.models) ? data.models : [];
    const models = rawModels
      .flatMap((entry) =>
        isRecord(entry) && typeof entry.name === "string" && entry.name.trim()
          ? [entry.name.trim()]
          : [],
      )
      .filter((name) => !name.endsWith(":cloud"));
    return { reachable: true, models };
  } catch {
    return { reachable: false, models: [] };
  } finally {
    clearTimeout(timer);
  }
}

/** Call local Ollama `/api/chat` (supports optional base64 JPEG images for vision models). */
export async function runOllamaChat(options: {
  baseUrl?: string;
  model: string;
  system: string;
  prompt: string;
  imagesBase64?: string[];
  formatJson?: boolean;
  signal: AbortSignal;
}): Promise<string> {
  const url = `${normalizeBaseUrl(options.baseUrl ?? DEFAULT_OLLAMA_URL)}/api/chat`;
  const userMessage: Record<string, unknown> = {
    role: "user",
    content: options.prompt,
  };
  if (options.imagesBase64?.length) {
    userMessage.images = options.imagesBase64;
  }

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: options.model,
      stream: false,
      ...(options.formatJson && { format: "json" }),
      messages: [
        { role: "system", content: options.system },
        userMessage,
      ],
    }),
    signal: options.signal,
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Ollama (${options.model}) returned HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`,
    );
  }

  const data: unknown = await response.json();
  const message = isRecord(data) && isRecord(data.message) ? data.message : undefined;
  const content = typeof message?.content === "string" ? message.content : "";
  if (!content.trim()) {
    throw new Error(`Ollama (${options.model}) returned an empty response.`);
  }
  return content;
}
