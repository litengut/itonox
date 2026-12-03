import { resolve } from "node:path";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/postcss";
import react from "@vitejs/plugin-react";

const packages = resolve(__dirname, "../../packages");
const alias = ["common", "element", "excalidraw", "math", "utils"].flatMap(
  (name) => {
    const root = resolve(packages, name, name === "excalidraw" ? "." : "src");
    return [
      {
        find: new RegExp(`^@excalidraw/${name}$`),
        replacement: resolve(
          root,
          name === "excalidraw" ? "index.tsx" : "index.ts",
        ),
      },
      {
        find: new RegExp(`^@excalidraw/${name}/(.+)$`),
        replacement: root + "/$1",
      },
    ];
  },
);

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: [{ find: "@", replacement: resolve(__dirname, "src") }, ...alias],
    dedupe: ["react", "react-dom"],
  },
  css: { postcss: { plugins: [tailwindcss()] } },
  build: { target: "chrome130", outDir: "dist/renderer" },
});
