import type { WebContents } from "electron";
import { z } from "zod";
import { defineMainExtension } from "@itonox/core/mainExtensions";
import { generate } from "./generate";
import { aiExtensionId, generateCallSchema } from "./protocol";

/**
 * Main-process half of `@itonox/ai`: lets renderer packages run one-off
 * prompts (`generate` in `@itonox/ai/client`). A run stops when its window
 * closes or the caller calls `stop(id)`.
 */
export const aiMainExtension = defineMainExtension({
  id: aiExtensionId,
  activateMain(ext) {
    const runs = new Map<string, AbortController>();
    ext.handle(
      "generate",
      async (sender: WebContents, call: unknown) => {
        const { id, ...request } = generateCallSchema.parse(call);
        const key = `${sender.id}:${id}`;
        if (runs.has(key)) throw new Error(`A run with id ${id} is already going.`);
        const controller = new AbortController();
        const cancel = () => controller.abort();
        runs.set(key, controller);
        sender.once("destroyed", cancel);
        try {
          return await generate(request, { signal: controller.signal, sender });
        } finally {
          sender.removeListener("destroyed", cancel);
          runs.delete(key);
        }
      },
      { sender: true },
    );
    ext.handle(
      "stop",
      (sender: WebContents, id: unknown) => {
        runs.get(`${sender.id}:${z.string().parse(id)}`)?.abort();
      },
      { sender: true },
    );
  },
});
