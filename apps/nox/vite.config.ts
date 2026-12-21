import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { portableNote } from "../../extensions/publishing/scripts/portable";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/postcss";
import solid from "@solidjs/vite-plugin";
import { devServer } from "./vite/dev";
import { excalidraw } from "./vite/excalidraw";

const packages = resolve(import.meta.dirname, "../../packages");
const extensions = resolve(import.meta.dirname, "../../extensions");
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

export default defineConfig(({ mode }) => ({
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
        /\/apps\/nox\/src\/.*\.tsx$/,
        /\/packages\/nox-[^/]+\/(?!node_modules\/).*\.tsx$/,
        /\/extensions\/[^/]+\/(?!node_modules\/).*\.tsx$/,
        /\/node_modules\/.*\.jsx$/,
      ],
      exclude: /\.react\.tsx$/,
    }),
    excalidraw(),
    portableNote(),
    ...devServer(),
  ],
  resolve: {
    alias: [
      { find: "@", replacement: resolve(import.meta.dirname, "src") },
      {
        find: /^@nox\/ext-git$/,
        replacement: resolve(extensions, "git/src/index.ts"),
      },
      {
        find: /^@nox\/ext-git\/(.+)$/,
        replacement: resolve(extensions, "git/src") + "/$1",
      },
      {
        find: /^@nox\/ext-graph$/,
        replacement: resolve(extensions, "graph/src/index.ts"),
      },
      {
        find: /^@nox\/ext-graph\/(.+)$/,
        replacement: resolve(extensions, "graph/src") + "/$1",
      },
      {
        find: /^@nox\/ext-instagram$/,
        replacement: resolve(extensions, "instagram/src/index.ts"),
      },
      {
        find: /^@nox\/ext-instagram\/(.+)$/,
        replacement: resolve(extensions, "instagram/src") + "/$1",
      },
      {
        find: /^@nox\/ext-map$/,
        replacement: resolve(extensions, "map/src/index.ts"),
      },
      {
        find: /^@nox\/ext-map\/(.+)$/,
        replacement: resolve(extensions, "map/src") + "/$1",
      },
      {
        find: /^@nox\/ext-onenote\/(.+)$/,
        replacement: resolve(extensions, "onenote/src") + "/$1",
      },
      {
        find: /^@nox\/ai$/,
        replacement: resolve(packages, "nox-ai/src/index.ts"),
      },
      {
        find: /^@nox\/ai\/(.+)$/,
        replacement: resolve(packages, "nox-ai/src") + "/$1",
      },
      {
        find: /^@nox\/agent$/,
        replacement: resolve(packages, "nox-agent/src/index.ts"),
      },
      {
        find: /^@nox\/agent\/(.+)$/,
        replacement: resolve(packages, "nox-agent/src") + "/$1",
      },
      {
        find: /^@nox\/interactive\/(.+)$/,
        replacement: resolve(packages, "nox-interactive/src") + "/$1",
      },
      {
        find: /^@nox\/library$/,
        replacement: resolve(packages, "nox-library/index.ts"),
      },
      {
        find: /^@nox\/library\/(.+)$/,
        replacement: resolve(packages, "nox-library") + "/$1",
      },
      {
        find: /^@nox\/canvas$/,
        replacement: resolve(packages, "nox-canvas/index.ts"),
      },
      {
        find: /^@nox\/canvas\/(.+)$/,
        replacement: resolve(packages, "nox-canvas") + "/$1",
      },
      {
        find: /^@nox\/core$/,
        replacement: resolve(packages, "nox-core/src/index.ts"),
      },
      {
        find: /^@nox\/core\/(.+)$/,
        replacement: resolve(packages, "nox-core/src") + "/$1",
      },
      {
        find: /^@nox\/ui$/,
        replacement: resolve(packages, "nox-ui/src/index.ts"),
      },
      {
        find: /^@nox\/ui\/(.+)$/,
        replacement: resolve(packages, "nox-ui/src") + "/$1",
      },
      {
        find: /^@nox\/sidebar$/,
        replacement: resolve(packages, "nox-sidebar/src/index.ts"),
      },
      {
        find: /^@nox\/sidebar\/(.+)$/,
        replacement: resolve(packages, "nox-sidebar/src") + "/$1",
      },
      {
        find: /^@nox\/query$/,
        replacement: resolve(packages, "nox-query/src/index.ts"),
      },
      {
        find: /^@nox\/query\/(.+)$/,
        replacement: resolve(packages, "nox-query/src") + "/$1",
      },
      {
        find: /^@nox\/store$/,
        replacement: resolve(packages, "nox-store/src/index.ts"),
      },
      {
        find: /^@nox\/store\/(.+)$/,
        replacement: resolve(packages, "nox-store/src") + "/$1",
      },
      {
        find: /^@nox\/workspace$/,
        replacement: resolve(packages, "nox-workspace/index.ts"),
      },
      {
        find: /^@nox\/workspace\/(.+)$/,
        replacement: resolve(packages, "nox-workspace") + "/$1",
      },
      {
        find: /^@nox\/ext-pdf$/,
        replacement: resolve(extensions, "pdf/src/index.ts"),
      },
      {
        find: /^@nox\/ext-pdf\/(.+)$/,
        replacement: resolve(extensions, "pdf/src") + "/$1",
      },
      {
        find: /^@nox\/property-types$/,
        replacement: resolve(packages, "nox-property-types/src/index.ts"),
      },
      {
        find: /^@nox\/property-types\/(.+)$/,
        replacement: resolve(packages, "nox-property-types/src") + "/$1",
      },
      {
        find: /^@nox\/properties$/,
        replacement: resolve(packages, "nox-properties/src/index.ts"),
      },
      {
        find: /^@nox\/properties\/(.+)$/,
        replacement: resolve(packages, "nox-properties/src") + "/$1",
      },
    ],
    dedupe: ["solid-js", "@solidjs/web"],
  },
  optimizeDeps: { exclude: ["@ui-sdk/core", "@ui-sdk/solid"] },
  css: { postcss: { plugins: [tailwindcss()] } },
  build:
    mode === "portable"
      ? {
          lib: {
            entry: resolve(import.meta.dirname, "../../extensions/publishing/src/portable.ts"),
            formats: ["iife"],
            name: "NoxWebsite",
          },
          target: "es2022",
          copyPublicDir: false,
          outDir: "dist/portable",
        }
      : {
          target: "chrome130",
          outDir: "dist/renderer",
          rolldownOptions: {
            input: {
              main: resolve(import.meta.dirname, "index.html"),
              sandbox: resolve(import.meta.dirname, "sandbox.html"),
            },
          },
        },
}));
