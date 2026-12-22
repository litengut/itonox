import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { portableNote } from "../../../extensions/publishing/scripts/portable";
import type { PluginOption, UserConfig } from "vite";
import tailwindcss from "@tailwindcss/postcss";
import solid from "@solidjs/vite-plugin";
import { excalidraw } from "./excalidraw";

/** packages/nox: the app's pages (index.html, sandbox.html), src/ and public/. */
export const noxRoot = resolve(import.meta.dirname, "..");
const extensions = resolve(noxRoot, "../../extensions");
/** The checked-out branch, or the short commit when HEAD is detached. */
function gitBranch() {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: import.meta.dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  try {
    const branch = git("rev-parse", "--abbrev-ref", "HEAD");
    return branch === "HEAD" ? git("rev-parse", "--short", "HEAD") : branch;
  } catch {
    return "";
  }
}

export type NoxViteOptions = {
  mode: string;
  /** Absolute folder the app is built into (vite build). */
  outDir: string;
  /** Absolute folder for `--mode portable` (the Publishing extension's site runtime). */
  portableOutDir: string;
  /** Browser the build targets, such as "chrome130" for Electron. */
  target: string;
  /** The app's own plugins, such as its dev-server adjustments. */
  plugins?: PluginOption[];
};

/**
 * The Vite config of the Nox UI. Its root is packages/nox, so every app that
 * hosts the UI (apps/electron) builds the same index.html and sandbox.html; the
 * app says where the output goes and adds its own plugins.
 */
export function noxViteConfig({
  mode,
  outDir,
  portableOutDir,
  target,
  plugins = [],
}: NoxViteOptions): UserConfig {
  return {
    root: noxRoot,
    base: "./",
    define: {
      ...(mode === "portable"
        ? { "process.env.NODE_ENV": JSON.stringify("production") }
        : {}),
      "import.meta.env.VITE_NOX_BRANCH": JSON.stringify(gitBranch()),
    },
    plugins: [
      // The shell is Solid 2; Excalidraw stays React, mounted as an island
      // from `*.react.tsx` files. Solid also compiles the uncompiled `.jsx`
      // that libraries such as @ui-sdk/solid ship under the "solid" condition.
      solid({
        include: [
          /\/packages\/nox\/src\/.*\.tsx$/,
          /\/packages\/nox-[^/]+\/(?!node_modules\/).*\.tsx$/,
          /\/extensions\/[^/]+\/(?!node_modules\/).*\.tsx$/,
          /\/node_modules\/.*\.jsx$/,
        ],
        exclude: /\.react\.tsx$/,
      }),
      excalidraw(),
      portableNote(),
      ...plugins,
    ],
    resolve: {
      alias: [
        { find: "@", replacement: resolve(noxRoot, "src") },
      ],
      dedupe: ["solid-js", "@solidjs/web"],
    },
    optimizeDeps: { exclude: ["@ui-sdk/core", "@ui-sdk/solid"] },
    css: { postcss: { plugins: [tailwindcss()] } },
    build:
      mode === "portable"
        ? {
            lib: {
              entry: resolve(extensions, "publishing/src/portable.ts"),
              formats: ["iife"],
              name: "NoxWebsite",
            },
            target: "es2022",
            copyPublicDir: false,
            outDir: portableOutDir,
            // Outside the root, so Vite would not clear it by itself.
            emptyOutDir: true,
          }
        : {
            target,
            outDir,
            emptyOutDir: true,
            rolldownOptions: {
              input: {
                main: resolve(noxRoot, "index.html"),
                sandbox: resolve(noxRoot, "sandbox.html"),
              },
            },
          },
  };
}
