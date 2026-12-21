import { z } from "zod";
import { effortLevels } from "./models";
import type { GenerateResult } from "./generate";

/** The `ai` main extension's id: its IPC channels are `ext:ai:<method>`. */
export const aiExtensionId = "ai";

const efforts = effortLevels.map(({ value }) => value);

/** A `generate` call from the renderer, checked in the main process. */
export const generateCallSchema = z.object({
  /** Picked by the caller; `stop(id)` aborts the run. */
  id: z.string().min(1).max(100),
  system: z.string().max(64 * 1024),
  prompt: z.string().max(512 * 1024),
  model: z.string().min(1).max(200),
  effort: z.enum([efforts[0], ...efforts.slice(1)]).optional(),
  attachments: z
    .array(
      z.object({
        name: z.string().max(512),
        mediaType: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"]),
        data: z.string().max(14 * 1024 * 1024),
      }),
    )
    .max(8)
    .optional(),
  webSearch: z.boolean().optional(),
  json: z.boolean().optional(),
  ollamaUrl: z.string().max(500).optional(),
});
export type GenerateCall = z.input<typeof generateCallSchema>;

/** The `ai` main extension's methods, as `extensionBridge` types them. */
export type AiApi = {
  generate: (call: GenerateCall) => Promise<GenerateResult>;
  stop: (id: string) => Promise<void>;
};
