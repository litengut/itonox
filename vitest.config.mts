import path from "path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      // The property type renderers need the UI kit, which can't load on the server build tests use.
      {
        find: /^\.\/ui\/(ScalarRenderer|ChoiceRenderer|ListRenderer)$/,
        replacement: path.resolve(__dirname, "./packages/nox-property-types/src/rendererStubs.ts"),
      },
      // Vite's equivalent of the desktop bundler's Markdown text imports.
      {
        find: /^\.\.\/\.\.\/\.\.\/docs\/([\w-]+\.md)$/,
        replacement: path.resolve(__dirname, "docs/$1") + "?raw",
      },
      {
        find: /^@nox\/ext-git$/,
        replacement: path.resolve(__dirname, "./extensions/git/src/index.ts"),
      },
      {
        find: /^@nox\/ext-git\/(.+)$/,
        replacement: path.resolve(__dirname, "./extensions/git/src") + "/$1",
      },
      {
        find: /^@nox\/ext-onenote\/(.+)$/,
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
        find: /^@nox\/ai$/,
        replacement: path.resolve(__dirname, "./packages/nox-ai/src/index.ts"),
      },
      {
        find: /^@nox\/ai\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-ai/src") + "/$1",
      },
      {
        find: /^@nox\/agent$/,
        replacement: path.resolve(__dirname, "./packages/nox-agent/src/index.ts"),
      },
      {
        find: /^@nox\/agent\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-agent/src") + "/$1",
      },
      {
        find: /^@nox\/interactive\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-interactive/src") + "/$1",
      },
      {
        find: /^@nox\/library$/,
        replacement: path.resolve(__dirname, "./packages/nox-library/index.ts"),
      },
      {
        find: /^@nox\/library\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-library") + "/$1",
      },
      {
        find: /^@nox\/canvas$/,
        replacement: path.resolve(__dirname, "./packages/nox-canvas/index.ts"),
      },
      {
        find: /^@nox\/canvas\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-canvas") + "/$1",
      },
      {
        find: /^@nox\/core$/,
        replacement: path.resolve(__dirname, "./packages/nox-core/src/index.ts"),
      },
      {
        find: /^@nox\/core\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-core/src") + "/$1",
      },
      {
        find: /^@nox\/ui$/,
        replacement: path.resolve(__dirname, "./packages/nox-ui/src/index.ts"),
      },
      {
        find: /^@nox\/ui\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-ui/src") + "/$1",
      },
      {
        find: /^@nox\/query$/,
        replacement: path.resolve(__dirname, "./packages/nox-query/src/index.ts"),
      },
      {
        find: /^@nox\/query\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-query/src") + "/$1",
      },
      {
        find: /^@nox\/sidebar$/,
        replacement: path.resolve(__dirname, "./packages/nox-sidebar/src/index.ts"),
      },
      {
        find: /^@nox\/sidebar\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-sidebar/src") + "/$1",
      },
      {
        find: /^@nox\/store$/,
        replacement: path.resolve(__dirname, "./packages/nox-store/src/index.ts"),
      },
      {
        find: /^@nox\/store\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-store/src") + "/$1",
      },
      {
        find: /^@nox\/workspace$/,
        replacement: path.resolve(__dirname, "./packages/nox-workspace/index.ts"),
      },
      {
        find: /^@nox\/workspace\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-workspace") + "/$1",
      },
      {
        find: /^@nox\/property-types$/,
        replacement: path.resolve(__dirname, "./packages/nox-property-types/src/index.ts"),
      },
      {
        find: /^@nox\/property-types\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-property-types/src") + "/$1",
      },
      {
        find: /^@nox\/properties$/,
        replacement: path.resolve(__dirname, "./packages/nox-properties/src/index.ts"),
      },
      {
        find: /^@nox\/properties\/(.+)$/,
        replacement: path.resolve(__dirname, "./packages/nox-properties/src") + "/$1",
      },
      {
        find: /^@nox\/ext-pdf$/,
        replacement: path.resolve(__dirname, "./extensions/pdf/src/index.ts"),
      },
      {
        find: /^@nox\/ext-pdf\/(.+)$/,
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
