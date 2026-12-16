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

export type OllamaChatResult = {
  text: string;
  usage: { input: number; output: number };
};

/** Call local Ollama `/api/chat` with streaming so callers can show live progress. */
export async function runOllamaChat(options: {
  baseUrl?: string;
  model: string;
  system: string;
  prompt: string;
  imagesBase64?: string[];
  formatJson?: boolean;
  signal: AbortSignal;
  onStream?: (chars: number, snippet: string) => void;
}): Promise<OllamaChatResult> {
  const url = `${normalizeBaseUrl(options.baseUrl ?? DEFAULT_OLLAMA_URL)}/api/chat`;
  const userMessage: Record<string, unknown> = {
    role: "user",
    content: options.prompt,
  };
  if (options.imagesBase64?.length) {
    userMessage.images = options.imagesBase64;
  }

  const timeoutController = new AbortController();
  const onParentAbort = () => timeoutController.abort();
  options.signal.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => timeoutController.abort(), 120_000);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: options.model,
        stream: true,
        ...(options.formatJson && { format: "json" }),
        messages: [
          { role: "system", content: options.system },
          userMessage,
        ],
      }),
      signal: timeoutController.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    options.signal.removeEventListener("abort", onParentAbort);
    if (!options.signal.aborted && timeoutController.signal.aborted) {
      throw new Error(`Ollama (${options.model}) timed out after 120s.`);
    }
    throw error;
  }

  if (!response.ok) {
    clearTimeout(timer);
    options.signal.removeEventListener("abort", onParentAbort);
    const body = await response.text().catch(() => "");
    throw new Error(
      `Ollama (${options.model}) returned HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`,
    );
  }

  let content = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let lastEmit = 0;

  try {
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const chunk: unknown = JSON.parse(trimmed);
            if (isRecord(chunk)) {
              if (typeof chunk.prompt_eval_count === "number") {
                inputTokens = chunk.prompt_eval_count;
              }
              if (typeof chunk.eval_count === "number") {
                outputTokens = chunk.eval_count;
              }
            }
            const msg = isRecord(chunk) && isRecord(chunk.message) ? chunk.message : undefined;
            if (typeof msg?.content === "string" && msg.content) {
              content += msg.content;
              const now = Date.now();
              if (options.onStream && now - lastEmit >= 250) {
                lastEmit = now;
                const preview = content.replace(/\s+/g, " ").trim().slice(-110);
                options.onStream(content.length, preview);
              }
            }
          } catch {
            // Ignore partial NDJSON line.
          }
        }
      }
    } else {
      const data: unknown = await response.json();
      if (isRecord(data)) {
        if (typeof data.prompt_eval_count === "number") inputTokens = data.prompt_eval_count;
        if (typeof data.eval_count === "number") outputTokens = data.eval_count;
      }
      const message = isRecord(data) && isRecord(data.message) ? data.message : undefined;
      content = typeof message?.content === "string" ? message.content : "";
    }
  } catch (error) {
    if (!options.signal.aborted && timeoutController.signal.aborted) {
      throw new Error(`Ollama (${options.model}) timed out after 120s.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal.removeEventListener("abort", onParentAbort);
  }

  if (!content.trim()) {
    throw new Error(`Ollama (${options.model}) returned an empty response.`);
  }
  return {
    text: content,
    usage: { input: inputTokens, output: outputTokens },
  };
}
