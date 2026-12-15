import path from "path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      // The property type renderers need the UI kit, which can't load on the server build tests use.
      {
        find: /^\.\/ui\/(ScalarRenderer|ChoiceRenderer|ListRenderer)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-property-types/src/rendererStubs.ts"),
      },
      // Vite's equivalent of the desktop bundler's Markdown text imports.
      {
        find: /^\.\.\/\.\.\/\.\.\/docs\/([\w-]+\.md)$/,
        replacement: path.resolve(__dirname, "docs/$1") + "?raw",
      },
      {
        find: /^@itonox\/ext-git$/,
        replacement: path.resolve(__dirname, "./extensions/git/src/index.ts"),
      },
      {
        find: /^@itonox\/ext-git\/(.+)$/,
        replacement: path.resolve(__dirname, "./extensions/git/src") + "/$1",
      },
      {
        find: /^@itonox\/ext-onenote\/(.+)$/,
        replacement: path.resolve(__dirname, "./extensions/onenote/src") + "/$1",
      },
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
        find: /^@itonox\/agent$/,
        replacement: path.resolve(__dirname, "./packages/itonox-agent/src/index.ts"),
      },
      {
        find: /^@itonox\/agent\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-agent/src") + "/$1",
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
        find: /^@itonox\/query$/,
        replacement: path.resolve(__dirname, "./packages/itonox-query/src/index.ts"),
      },
      {
        find: /^@itonox\/query\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-query/src") + "/$1",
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
        replacement: path.resolve(__dirname, "./packages/itonox-workspace/index.ts"),
      },
      {
        find: /^@itonox\/workspace\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-workspace") + "/$1",
      },
      {
        find: /^@itonox\/property-types$/,
        replacement: path.resolve(__dirname, "./packages/itonox-property-types/src/index.ts"),
      },
      {
        find: /^@itonox\/property-types\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-property-types/src") + "/$1",
      },
      {
        find: /^@itonox\/properties$/,
        replacement: path.resolve(__dirname, "./packages/itonox-properties/src/index.ts"),
      },
      {
        find: /^@itonox\/properties\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/itonox-properties/src") + "/$1",
      },
      {
        find: /^@itonox\/ext-pdf$/,
        replacement: path.resolve(__dirname, "./extensions/pdf/src/index.ts"),
      },
      {
        find: /^@itonox\/ext-pdf\/(.+)$/,
        replacement: path.resolve(__dirname, "./extensions/pdf/src") + "/$1",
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
