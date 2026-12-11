import path from "path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@excalidraw\/common$/,
        replacement: path.resolve(__dirname, "./packages/common/src/index.ts"),
      },
      {
        find: /^@excalidraw\/common\/(.*?)/,
        replacement: path.resolve(__dirname, "./packages/common/src/$1"),
      },
      {
        find: /^@excalidraw\/element$/,
        replacement: path.resolve(__dirname, "./packages/element/src/index.ts"),
      },
      {
        find: /^@excalidraw\/element\/(.*?)/,
        replacement: path.resolve(__dirname, "./packages/element/src/$1"),
      },
      {
        find: /^@excalidraw\/excalidraw$/,
        replacement: path.resolve(__dirname, "./packages/excalidraw/index.tsx"),
      },
      {
        find: /^@excalidraw\/excalidraw\/(.*?)/,
        replacement: path.resolve(__dirname, "./packages/excalidraw/$1"),
      },
      {
        find: /^@excalidraw\/math$/,
        replacement: path.resolve(__dirname, "./packages/math/src/index.ts"),
      },
      {
        find: /^@excalidraw\/math\/(.*?)/,
        replacement: path.resolve(__dirname, "./packages/math/src/$1"),
      },
      {
        find: /^@excalidraw\/utils$/,
        replacement: path.resolve(__dirname, "./packages/utils/src/index.ts"),
      },
      {
        find: /^@excalidraw\/utils\/(.*?)/,
        replacement: path.resolve(__dirname, "./packages/utils/src/$1"),
      },
      {
        find: /^@itonox\/onenote$/,
        replacement: path.resolve(__dirname, "./packages/itonox-onenote/src/index.ts"),
      },
      {
        find: /^@itonox\/onenote\/sharepoint$/,
        replacement: path.resolve(__dirname, "./packages/itonox-onenote/src/sharepoint.ts"),
      },
      {
        find: /^@itonox\/onenote\/writer$/,
        replacement: path.resolve(__dirname, "./packages/itonox-onenote/src/writer/index.ts"),
      },
      {
        find: /^@itonox\/onenote\/sync-diff$/,
        replacement: path.resolve(__dirname, "./packages/itonox-onenote/src/sync-diff.ts"),
      },
      {
        find: /^@itonox\/agent$/,
        replacement: path.resolve(__dirname, "./packages/itonox-agent/src/index.ts"),
      },
      {
        find: /^@itonox\/agent\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-agent/src") + "/$1",
      },
      {
        find: /^@itonox\/interactive$/,
        replacement: path.resolve(__dirname, "./packages/itonox-interactive/src/index.ts"),
      },
      {
        find: /^@itonox\/interactive\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-interactive/src") + "/$1",
      },
      {
        find: /^@itonox\/notes$/,
        replacement: path.resolve(__dirname, "./packages/itonox-notes/index.ts"),
      },
      {
        find: /^@itonox\/notes\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-notes") + "/$1",
      },
      {
        find: /^@itonox\/library$/,
        replacement: path.resolve(__dirname, "./packages/itonox-library/index.ts"),
      },
      {
        find: /^@itonox\/library\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-library") + "/$1",
      },
      {
        find: /^@itonox\/canvas$/,
        replacement: path.resolve(__dirname, "./packages/itonox-canvas/index.ts"),
      },
      {
        find: /^@itonox\/canvas\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-canvas") + "/$1",
      },
      {
        find: /^@itonox\/onenote-sync$/,
        replacement: path.resolve(__dirname, "./packages/itonox-onenote-sync/src/index.ts"),
      },
      {
        find: /^@itonox\/onenote-sync\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-onenote-sync/src") + "/$1",
      },
      {
        find: /^@itonox\/core$/,
        replacement: path.resolve(__dirname, "./packages/itonox-core/src/index.ts"),
      },
      {
        find: /^@itonox\/core\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-core/src") + "/$1",
      },
      {
        find: /^@itonox\/ui$/,
        replacement: path.resolve(__dirname, "./packages/itonox-ui/src/index.ts"),
      },
      {
        find: /^@itonox\/ui\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-ui/src") + "/$1",
      },
      {
        find: /^@itonox\/sidebar$/,
        replacement: path.resolve(__dirname, "./packages/itonox-sidebar/src/index.ts"),
      },
      {
        find: /^@itonox\/sidebar\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-sidebar/src") + "/$1",
      },
      {
        find: /^@itonox\/store$/,
        replacement: path.resolve(__dirname, "./packages/itonox-store/src/index.ts"),
      },
      {
        find: /^@itonox\/store\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-store/src") + "/$1",
      },
      {
        find: /^@itonox\/workspace$/,
        replacement: path.resolve(__dirname, "./packages/itonox-workspace/src/index.ts"),
      },
      {
        find: /^@itonox\/workspace\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-workspace/src") + "/$1",
      },
      {
        find: /^@itonox\/tags$/,
        replacement: path.resolve(__dirname, "./packages/itonox-tags/src/index.ts"),
      },
      {
        find: /^@itonox\/tags\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-tags/src") + "/$1",
      },
      {
        find: /^@itonox\/pdf$/,
        replacement: path.resolve(__dirname, "./packages/itonox-pdf/index.ts"),
      },
      {
        find: /^@itonox\/pdf\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-pdf") + "/$1",
      },
    ],
  },
  //@ts-ignore
  test: {
    // Since hooks are running in stack in v2, which means all hooks run serially whereas
    // we need to run them in parallel
    sequence: {
      hooks: "parallel",
    },
    setupFiles: ["./setupTests.ts"],
    globals: true,
    environment: "jsdom",
    coverage: {
      reporter: ["text", "json-summary", "json", "html", "lcovonly"],
      // Since v2, it ignores empty lines by default and we need to disable it as it affects the coverage
      // Additionally the thresholds also needs to be updated slightly as a result of this change
      ignoreEmptyLines: false,
      thresholds: {
        lines: 60,
        branches: 70,
        functions: 63,
        statements: 60,
      },
    },
  },
});
