import { resolve } from "node:path";

export const workerEntry = resolve(import.meta.dirname, "../worker/worker.js");
export const publishingDefines = {
  // Public PKCE registration. No client secret belongs in the desktop app.
  NOX_CF_CLIENT: JSON.stringify(
    process.env.NOX_CF_CLIENT ?? "076cedad23f1ec80f582e9afb7696e0b",
  ),
  NOX_CF_SCOPES: JSON.stringify(
    process.env.NOX_CF_SCOPES ?? "workers-scripts.admin workers-scripts.edit workers-r2.write",
  ),
};
