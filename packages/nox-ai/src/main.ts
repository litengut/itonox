import type { HostClient } from "@nox/core/hostClient";
import { z } from "zod";
import { defineMainExtension } from "@nox/core/mainExtensions";
import { generate } from "./generate";
import { aiExtensionId, generateCallSchema } from "./protocol";

/**
 * Main-process half of `@nox/ai`: lets renderer packages run one-off
 * prompts (`generate` in `@nox/ai/client`). A run stops when its window
 * closes or the caller calls `stop(id)`.
 */
export const aiMainExtension = defineMainExtension({
  id: aiExtensionId,
  activateMain(ext) {
    const runs = new Map<string, AbortController>();
    ext.handle(
      "generate",
      async (client: HostClient, call: unknown) => {
        const { id, ...request } = generateCallSchema.parse(call);
        const key = `${client.id}:${id}`;
        if (runs.has(key)) throw new Error(`A run with id ${id} is already going.`);
        const controller = new AbortController();
        const cancel = () => controller.abort();
        runs.set(key, controller);
        const unsubscribe = client.onClose(cancel);
        try {
          return await generate(request, {
            signal: controller.signal,
            client,
            runtime: { cwd: ext.workingDirectory, packaged: ext.packaged },
          });
        } finally {
          unsubscribe();
          runs.delete(key);
        }
      },
      { client: true },
    );
    ext.handle(
      "stop",
      (client: HostClient, id: unknown) => {
        runs.get(`${client.id}:${z.string().parse(id)}`)?.abort();
      },
      { client: true },
    );
  },
});
