import { transformAsync } from "@babel/core";
import type { Plugin, Rollup } from "vite";

/**
 * Compiles Itonox's Solid 2 components with Solid's Babel compiler.
 *
 * The official `@solidjs/vite-plugin` needs Vite 8, and the Excalidraw
 * packages still build with this repo's Vite. So this small plugin only
 * touches the app's own `.tsx` files; Excalidraw, the packages, and any
 * `*.react.tsx` island keep going through the React JSX pipeline.
 */
export function solid(options: { include: RegExp }): Plugin {
  return {
    name: "itonox-solid",
    enforce: "pre",
    async transform(code, id) {
      const file = id.split("?")[0]!;
      if (
        !file.endsWith(".tsx") ||
        file.endsWith(".react.tsx") ||
        file.includes("/node_modules/") ||
        !options.include.test(file)
      )
        return null;
      const result = await transformAsync(code, {
        filename: file,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        presets: [
          [
            "@babel/preset-typescript",
            { onlyRemoveTypeImports: false },
          ],
        ],
        plugins: [
          [
            "@solidjs/babel-plugin",
            { moduleName: "@solidjs/web", generate: "dom" },
          ],
        ],
      });
      if (!result?.code) return null;
      return {
        code: result.code,
        map: result.map as unknown as Rollup.SourceMapInput,
      };
    },
  };
}
