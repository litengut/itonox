import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { build, defineConfig } from "vite";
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
    "import.meta.env.VITE_ITONOX_BRANCH": JSON.stringify(gitBranch()),
  },
  plugins: [
    // The shell is Solid 2; Excalidraw stays React, mounted as an island
    // from `*.react.tsx` files. Solid also compiles the uncompiled `.jsx`
    // that libraries such as @ui-sdk/solid ship under the "solid" condition.
    solid({
      include: [
        /\/apps\/nox\/src\/.*\.tsx$/,
        /\/packages\/itonox-[^/]+\/(?!node_modules\/).*\.tsx$/,
        /\/extensions\/[^/]+\/(?!node_modules\/).*\.tsx$/,
        /\/node_modules\/.*\.jsx$/,
      ],
      exclude: /\.react\.tsx$/,
    }),
    excalidraw(),
    {
      name: "portable-note",
      resolveId(id) {
        if (id === "virtual:portable-note") return "\0" + id;
      },
      async load(id) {
        if (id !== "\0virtual:portable-note") return;
        const result = await build({
          mode: "portable",
          build: { write: false },
          logLevel: "error",
        });
        const output = (Array.isArray(result) ? result[0] : result) as {
          output: Array<{
            type: string;
            code?: string;
            source?: string;
            fileName: string;
          }>;
        };
        const js = output.output.find((x) => x.type === "chunk")!.code;
        const css = output.output
          .filter((x) => x.fileName.endsWith(".css"))
          .map((x) => x.source)
          .join("");
        return "export default " + JSON.stringify({ js, css });
      },
    },
    ...devServer(),
  ],
  resolve: {
    alias: [
      { find: "@", replacement: resolve(import.meta.dirname, "src") },
      {
        find: /^@itonox\/ext-git$/,
        replacement: resolve(extensions, "git/src/index.ts"),
      },
      {
        find: /^@itonox\/ext-git\/(.+)$/,
        replacement: resolve(extensions, "git/src") + "/$1",
      },
      {
        find: /^@itonox\/ext-instagram$/,
        replacement: resolve(extensions, "instagram/src/index.ts"),
      },
      {
        find: /^@itonox\/ext-instagram\/(.+)$/,
        replacement: resolve(extensions, "instagram/src") + "/$1",
      },
      {
        find: /^@itonox\/ext-map$/,
        replacement: resolve(extensions, "map/src/index.ts"),
      },
      {
        find: /^@itonox\/ext-map\/(.+)$/,
        replacement: resolve(extensions, "map/src") + "/$1",
      },
      {
        find: /^@itonox\/ext-onenote\/(.+)$/,
        replacement: resolve(extensions, "onenote/src") + "/$1",
      },
      {
        find: /^@itonox\/agent$/,
        replacement: resolve(packages, "itonox-agent/src/index.ts"),
      },
      {
        find: /^@itonox\/agent\/(.+)$/,
        replacement: resolve(packages, "itonox-agent/src") + "/$1",
      },
      {
        find: /^@itonox\/interactive\/(.+)$/,
        replacement: resolve(packages, "itonox-interactive/src") + "/$1",
      },
      {
        find: /^@itonox\/library$/,
        replacement: resolve(packages, "itonox-library/index.ts"),
      },
      {
        find: /^@itonox\/library\/(.+)$/,
        replacement: resolve(packages, "itonox-library") + "/$1",
      },
      {
        find: /^@itonox\/canvas$/,
        replacement: resolve(packages, "itonox-canvas/index.ts"),
      },
      {
        find: /^@itonox\/canvas\/(.+)$/,
        replacement: resolve(packages, "itonox-canvas") + "/$1",
      },
      {
        find: /^@itonox\/core$/,
        replacement: resolve(packages, "itonox-core/src/index.ts"),
      },
      {
        find: /^@itonox\/core\/(.+)$/,
        replacement: resolve(packages, "itonox-core/src") + "/$1",
      },
      {
        find: /^@itonox\/ui$/,
        replacement: resolve(packages, "itonox-ui/src/index.ts"),
      },
      {
        find: /^@itonox\/ui\/(.+)$/,
        replacement: resolve(packages, "itonox-ui/src") + "/$1",
      },
      {
        find: /^@itonox\/sidebar$/,
        replacement: resolve(packages, "itonox-sidebar/src/index.ts"),
      },
      {
        find: /^@itonox\/sidebar\/(.+)$/,
        replacement: resolve(packages, "itonox-sidebar/src") + "/$1",
      },
      {
        find: /^@itonox\/query$/,
        replacement: resolve(packages, "itonox-query/src/index.ts"),
      },
      {
        find: /^@itonox\/query\/(.+)$/,
        replacement: resolve(packages, "itonox-query/src") + "/$1",
      },
      {
        find: /^@itonox\/store$/,
        replacement: resolve(packages, "itonox-store/src/index.ts"),
      },
      {
        find: /^@itonox\/store\/(.+)$/,
        replacement: resolve(packages, "itonox-store/src") + "/$1",
      },
      {
        find: /^@itonox\/workspace$/,
        replacement: resolve(packages, "itonox-workspace/index.ts"),
      },
      {
        find: /^@itonox\/workspace\/(.+)$/,
        replacement: resolve(packages, "itonox-workspace") + "/$1",
      },
      {
        find: /^@itonox\/ext-pdf$/,
        replacement: resolve(extensions, "pdf/src/index.ts"),
      },
      {
        find: /^@itonox\/ext-pdf\/(.+)$/,
        replacement: resolve(extensions, "pdf/src") + "/$1",
      },
      {
        find: /^@itonox\/property-types$/,
        replacement: resolve(packages, "itonox-property-types/src/index.ts"),
      },
      {
        find: /^@itonox\/property-types\/(.+)$/,
        replacement: resolve(packages, "itonox-property-types/src") + "/$1",
      },
      {
        find: /^@itonox\/properties$/,
        replacement: resolve(packages, "itonox-properties/src/index.ts"),
      },
      {
        find: /^@itonox\/properties\/(.+)$/,
        replacement: resolve(packages, "itonox-properties/src") + "/$1",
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
            entry: resolve(import.meta.dirname, "src/portable.ts"),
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
