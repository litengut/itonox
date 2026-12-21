/**
 * Zod schemas for the arguments of every request channel in `channels.ts`.
 * Kept apart from it because the sandboxed preload script bundles
 * `channels.ts` and must not pull Zod in.
 *
 * Note contents are not described here: the library validates and migrates
 * them itself (and must keep accepting every note already on disk), so those
 * arguments pass through as `unknown`.
 */
import { z } from "zod";
import type { RequestChannel } from "./channels";

/** The arguments of one call, as the array `ipcRenderer.invoke` passes. */
const args = ((...items: z.ZodType[]) => z.tuple(items as never)) as {
  (): z.ZodTuple<[]>;
  <T extends [z.ZodType, ...z.ZodType[]]>(...items: T): z.ZodTuple<T>;
};
const anything = z.unknown().optional();

const noArgs = args();
const oneAnything = args(anything);

const capturePart = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive().max(10000),
  height: z.number().positive().max(10000),
});

export const maxAssetBytes = 20 * 1024 * 1024;

const assetBytes = z.custom<Uint8Array>((value) => value instanceof Uint8Array, {
  message: "Asset data must be bytes.",
}).refine((value) => value.byteLength <= maxAssetBytes, {
  message: "Assets can be at most 20 MB.",
});

const assetNoteId = z.string().min(1);

export const channelSchemas = {
  "notes:load": noArgs,
  "notes:migrate": noArgs,
  "notes:save": oneAnything,
  "notes:save-changes": oneAnything,
  "spaces:load": noArgs,
  "spaces:save": oneAnything,
  "properties:migrate": oneAnything,
  "properties:load": noArgs,
  "properties:save": oneAnything,
  "preferences:load-sync": noArgs,
  "preferences:save": oneAnything,
  "library:location": noArgs,
  "library:choose": noArgs,
  "library:reveal": noArgs,
  "interactive:compile": args(
    z.object({
      source: z.string().max(2_000_000),
      globals: z.array(z.string().max(80)).max(4000),
      theme: z.string().max(200_000),
      mode: z.enum(["module", "block"]).optional(),
    }),
  ),
  "interactive:write-asset": args(assetNoteId, z.string(), assetBytes),
  "interactive:remove-asset": args(assetNoteId, z.string()),
  "interactive:docs": args(
    z.string().max(80).nullish(),
    z.string().max(160).nullish(),
  ),
  "interactive:capture": args(capturePart),
  "agent:run": oneAnything,
  "agent:index": args(anything, anything, anything),
  "agent:stop": noArgs,
  "agent:reply": oneAnything,
  "semantic:status": noArgs,
  "semantic:plan": args(
    z.unknown().transform((value) => (Array.isArray(value) ? value : [])),
  ),
  "semantic:embed": args(
    z.unknown().transform((value) => (Array.isArray(value) ? value : [])),
  ),
  "semantic:search": args(
    z.unknown().transform((value) => (typeof value === "string" ? value : "")),
    anything,
  ),
  "semantic:pull": noArgs,
  "semantic:clear": noArgs,
  "window:buttons": oneAnything,
  "log:write": oneAnything,
  "logs:reveal": noArgs,
} as const satisfies Record<RequestChannel, z.ZodType>;
