import { publishingDefines, workerEntry } from "../../../extensions/publishing/scripts/desktop";
import { resolve } from "node:path";
import { buildAppleMapsAddon } from "../../../extensions/map/scripts/buildNative";

// The slice of Bun's API used here (`@types/bun` isn't a dependency).
type BunPlugin = {
  name: string;
  setup(build: {
    onResolve(
      options: { filter: RegExp },
      callback: (args: { path: string }) => { path: string; external: boolean },
    ): void;
  }): void;
};
declare const Bun: {
  build(options: {
    entrypoints: string[];
    target: "node" | "browser";
    format: "esm" | "cjs";
    naming: string;
    outdir: string;
    plugins: BunPlugin[];
    define?: Record<string, string>;
    metafile?: boolean;
  }): Promise<{
    success: boolean;
    logs: unknown[];
    /** Input paths are relative to the working directory. */
    metafile?: { inputs: Record<string, unknown> };
  }>;
};

const root = resolve(import.meta.dirname, "..");

/**
 * npm packages stay external (Electron loads them from node_modules), but the
 * `@itonox/*` workspace packages ship TypeScript sources, so they are bundled
 * in. `bun build --packages=external` can't tell the two apart.
 */
const externalNpmPackages: BunPlugin = {
  name: "external-npm-packages",
  setup(build) {
    build.onResolve({ filter: /^(?!@itonox\/|@\/|\.|\/)/ }, (args) => ({
      path: args.path,
      external: true,
    }));
  },
};

const entries = [
  { entry: "electron/main.ts", format: "esm", output: "main.js" },
  { entry: "electron/preload.ts", format: "cjs", output: "preload.cjs" },
] as const;

/**
 * Builds the Electron main and preload scripts into `outdir`. Resolves to the
 * absolute paths of every source file bundled in, so development can rebuild
 * only when one of them changes.
 */
export async function buildDesktop(outdir: string) {
  const inputs = new Set<string>();
  const collect = (metafile?: { inputs: Record<string, unknown> }) => {
    for (const input of Object.keys(metafile?.inputs ?? {}))
      inputs.add(resolve(input));
  };
  // Ship the Worker with its dependencies so setup needs no local CLI.
  const worker = await Bun.build({
    entrypoints: [workerEntry],
    target: "browser",
    format: "esm",
    naming: "publishing-worker.mjs",
    outdir: resolve(root, outdir),
    plugins: [],
    metafile: true,
  });
  if (!worker.success) throw Error(worker.logs.join("\n"));
  collect(worker.metafile);
  for (const { entry, format, output } of entries) {
    const result = await Bun.build({
      entrypoints: [resolve(root, entry)],
      target: "node",
      format,
      naming: output,
      outdir: resolve(root, outdir),
      plugins: [externalNpmPackages],
      define: publishingDefines,
      metafile: true,
    });
    if (!result.success) {
      for (const log of result.logs) console.error(log);
      throw new Error(`Could not build ${entry}.`);
    }
    collect(result.metafile);
  }
  buildAppleMapsAddon(resolve(root, outdir, "nox_apple_maps.node"));
  return inputs;
}

if (import.meta.main) await buildDesktop(process.argv[2] ?? "dist/desktop");
