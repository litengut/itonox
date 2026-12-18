import { extensionBridge } from "@itonox/core/extensions";
import type { GenerateResult } from "./generate";
import { aiExtensionId, type AiApi, type GenerateCall } from "./protocol";

const bridge = extensionBridge<AiApi>(aiExtensionId);

export type ClientGenerateRequest = Omit<GenerateCall, "id">;

/**
 * Runs a one-off prompt from the renderer (through the main process) and
 * resolves with the reply. Aborting `signal` stops the run.
 */
export async function generate(
  request: ClientGenerateRequest,
  signal?: AbortSignal,
): Promise<GenerateResult> {
  signal?.throwIfAborted();
  const id = crypto.randomUUID();
  const stop = () => void bridge.invoke("stop", id);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    return await bridge.invoke("generate", { ...request, id });
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

export { extractJson } from "./json";
export type { GenerateResult };
