import { resolve } from "node:path";
import { defineConfig } from "vite";
import { noxViteConfig } from "../../packages/nox/vite/config";
import { devServer } from "./vite/dev";

export default defineConfig(({ mode }) =>
  noxViteConfig({
    mode,
    outDir: resolve(import.meta.dirname, "dist/renderer"),
    portableOutDir: resolve(import.meta.dirname, "dist/portable"),
    target: "chrome130",
    plugins: devServer(),
  }),
);
