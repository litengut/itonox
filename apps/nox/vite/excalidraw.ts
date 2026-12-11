import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import type { Plugin, PluginOption } from "vite";

const packages = resolve(import.meta.dirname, "../../../packages");

/**
 * Everything the React side needs. Excalidraw is compiled from the workspace
 * sources (its package.json points at prebuilt bundles this repo never
 * builds), and React only sees those packages plus `*.react.tsx` islands.
 */
export function excalidraw(): PluginOption[] {
  const alias = ["common", "element", "excalidraw", "math", "utils"].flatMap(
    (name) => {
      const root = resolve(packages, name, name === "excalidraw" ? "." : "src");
      const entry = name === "excalidraw" ? "index.tsx" : "index.ts";
      return [
        {
          find: new RegExp(`^@excalidraw/${name}$`),
          replacement: resolve(root, entry),
        },
        {
          find: new RegExp(`^@excalidraw/${name}/(.+)$`),
          replacement: root + "/$1",
        },
      ];
    },
  );

  const config: Plugin = {
    name: "itonox-excalidraw",
    config: () => ({
      resolve: { alias, dedupe: ["react", "react-dom"] },
    }),
  };

  return [react({ include: /(\/packages\/(?!itonox-)[^/]+\/.*\.[jt]sx?|\.react\.tsx)$/ }), config];
}
