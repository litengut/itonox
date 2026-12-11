import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/postcss";
import react from "@vitejs/plugin-react";
import { solid } from "./vite-solid";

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

/** The checked-out branch, or the short commit when HEAD is detached. */
function gitBranch() {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: __dirname,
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

export default defineConfig({
  base: "./",
  define: {
    "import.meta.env.VITE_ITONOX_BRANCH": JSON.stringify(gitBranch()),
  },
  plugins: [
    // The shell is Solid 2. Excalidraw stays React and is mounted as an
    // island from `*.react.tsx` files, so React only sees those and the
    // workspace packages.
    solid({ include: /\/apps\/itonox\/(src|onenote)\// }),
    react({ include: /(\/packages\/.*\.[jt]sx?|\.react\.tsx)$/ }),
    {
      name: "itonox-sandbox-cors",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          // Key Chromium's immutable dep cache by Origin so same-origin
          // requests from index.html don't poison Origin: null fetches from
          // the sandboxed iframe.
          res.setHeader("Vary", "Origin");
          if (req.headers.origin === "null") {
            res.setHeader("Access-Control-Allow-Origin", "*");
            if (req.method === "OPTIONS") {
              res.statusCode = 204;
              res.end();
              return;
            }
          }
          next();
        });
      },
    },
    {
      name: "itonox-dev-csp",
      apply: "serve",
      transformIndexHtml: {
        order: "post",
        handler(html, { server }) {
          const hashes = [
            ...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g),
          ]
            .map(
              ([, script]) =>
                `'sha256-${createHash("sha256")
                  .update(script)
                  .digest("base64")}'`,
            )
            .join(" ");
          const address = server?.httpServer?.address();
          const origin =
            address && typeof address === "object"
              ? `http://127.0.0.1:${address.port}`
              : "";
          const socket =
            address && typeof address === "object"
              ? ` ws://127.0.0.1:${address.port}`
              : "";
          return html
            .replaceAll("itonox://app", origin || "itonox://app")
            .replace(
              /script-src ([^;]+)/,
              (_, current) => `script-src ${current}${hashes ? ` ${hashes}` : ""}`,
            )
            .replace("connect-src 'self'", `connect-src 'self'${socket}`)
            .replace(
              "connect-src 'none'",
              origin ? `connect-src ${origin}${socket}` : "connect-src 'none'",
            );
        },
      },
    },
  ],
  resolve: {
    alias: [
      { find: "@", replacement: resolve(__dirname, "src") },
      {
        find: "@itonox/onenote",
        replacement: resolve(packages, "itonox-onenote/src/index.ts"),
      },
      {
        find: "@itonox/onenote/sync-diff",
        replacement: resolve(packages, "itonox-onenote/src/sync-diff.ts"),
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
        find: /^@itonox\/interactive$/,
        replacement: resolve(packages, "itonox-interactive/src/index.ts"),
      },
      {
        find: /^@itonox\/interactive\/(.+)$/,
        replacement: resolve(packages, "itonox-interactive/src") + "/$1",
      },
      {
        find: /^@itonox\/tags$/,
        replacement: resolve(packages, "itonox-tags/src/index.ts"),
      },
      {
        find: /^@itonox\/tags\/(.+)$/,
        replacement: resolve(packages, "itonox-tags/src") + "/$1",
      },
      ...alias,
    ],
    dedupe: ["react", "react-dom", "solid-js", "@solidjs/web"],
  },
  optimizeDeps: { exclude: ["@ui-sdk/core", "@ui-sdk/solid"] },
  css: { postcss: { plugins: [tailwindcss()] } },
  build: {
    target: "chrome130",
    outDir: "dist/renderer",
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        sandbox: resolve(__dirname, "sandbox.html"),
      },
    },
  },
});
