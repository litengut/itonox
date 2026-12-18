// Renderer-safe entry: the model catalog, types and pure helpers. The
// runner, providers and `generate` (Electron, SDKs, CLIs) are main-process
// only, behind `@itonox/ai/runner`, `@itonox/ai/generate` and `@itonox/ai/main`;
// renderer code runs prompts with `generate` from `@itonox/ai/client`.
export * from "./models";
export * from "./types";
export * from "./steps";
export * from "./json";
export { aiExtensionId, type AiApi, type GenerateCall } from "./protocol";
