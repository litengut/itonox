import { createHash } from "node:crypto";
import type { Plugin } from "vite";

/**
 * Dev-server-only plugins. Production serves the renderer from the
 * `itonox://app` scheme; under `vite dev` it comes from the dev server, so
 * the sandboxed iframe and the pages' CSP need adjusting to match.
 */
export function devServer(): Plugin[] {
  return [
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
  ];
}
