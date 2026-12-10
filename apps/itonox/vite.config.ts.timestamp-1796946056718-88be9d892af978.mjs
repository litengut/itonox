// vite.config.ts
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { defineConfig } from "file:///Users/litengut/Projects/itonyx/node_modules/vite/dist/node/index.js";
import tailwindcss from "file:///Users/litengut/Projects/itonyx/node_modules/@tailwindcss/postcss/dist/index.mjs";
import react from "file:///Users/litengut/Projects/itonyx/node_modules/@vitejs/plugin-react/dist/index.mjs";

// vite-solid.ts
import { transformAsync } from "file:///Users/litengut/Projects/itonyx/apps/itonox/node_modules/@babel/core/lib/index.js";
function solid(options) {
  return {
    name: "itonox-solid",
    enforce: "pre",
    async transform(code, id) {
      const file = id.split("?")[0];
      if (!file.endsWith(".tsx") || file.endsWith(".react.tsx") || file.includes("/node_modules/") || !options.include.test(file))
        return null;
      const result = await transformAsync(code, {
        filename: file,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        presets: [
          [
            "@babel/preset-typescript",
            { onlyRemoveTypeImports: false }
          ]
        ],
        plugins: [
          [
            "@solidjs/babel-plugin",
            { moduleName: "@solidjs/web", generate: "dom" }
          ]
        ]
      });
      if (!result?.code)
        return null;
      return {
        code: result.code,
        map: result.map
      };
    }
  };
}

// vite.config.ts
var __vite_injected_original_dirname = "/Users/litengut/Projects/itonyx/apps/itonox";
var packages = resolve(__vite_injected_original_dirname, "../../packages");
var alias = ["common", "element", "excalidraw", "math", "utils"].flatMap(
  (name) => {
    const root = resolve(packages, name, name === "excalidraw" ? "." : "src");
    return [
      {
        find: new RegExp(`^@excalidraw/${name}$`),
        replacement: resolve(
          root,
          name === "excalidraw" ? "index.tsx" : "index.ts"
        )
      },
      {
        find: new RegExp(`^@excalidraw/${name}/(.+)$`),
        replacement: root + "/$1"
      }
    ];
  }
);
function gitBranch() {
  const git = (...args) => execFileSync("git", args, {
    cwd: __vite_injected_original_dirname,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  }).trim();
  try {
    const branch = git("rev-parse", "--abbrev-ref", "HEAD");
    return branch === "HEAD" ? git("rev-parse", "--short", "HEAD") : branch;
  } catch {
    return "";
  }
}
var vite_config_default = defineConfig({
  base: "./",
  define: {
    "import.meta.env.VITE_ITONOX_BRANCH": JSON.stringify(gitBranch())
  },
  plugins: [
    // The shell is Solid 2. Excalidraw stays React and is mounted as an
    // island from `*.react.tsx` files, so React only sees those and the
    // workspace packages.
    solid({ include: /\/apps\/itonox\/(src|onenote)\// }),
    react({ include: /(\/packages\/.*\.[jt]sx?|\.react\.tsx)$/ }),
    {
      name: "itonox-dev-csp",
      apply: "serve",
      transformIndexHtml: {
        order: "post",
        handler(html, { server }) {
          const hashes = [
            ...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)
          ].map(
            ([, script]) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`
          ).join(" ");
          const address = server?.httpServer?.address();
          const socket = address && typeof address === "object" ? ` ws://127.0.0.1:${address.port}` : "";
          return html.replace("script-src 'self'", `script-src 'self' ${hashes}`).replace("connect-src 'self'", `connect-src 'self'${socket}`);
        }
      }
    }
  ],
  resolve: {
    alias: [
      { find: "@", replacement: resolve(__vite_injected_original_dirname, "src") },
      {
        find: "@itonox/onenote",
        replacement: resolve(packages, "itonox-onenote/src/index.ts")
      },
      {
        find: "@itonox/onenote/sync-diff",
        replacement: resolve(packages, "itonox-onenote/src/sync-diff.ts")
      },
      ...alias
    ],
    dedupe: ["react", "react-dom", "solid-js", "@solidjs/web"]
  },
  optimizeDeps: { exclude: ["@ui-sdk/core", "@ui-sdk/solid"] },
  css: { postcss: { plugins: [tailwindcss()] } },
  build: { target: "chrome130", outDir: "dist/renderer" }
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcudHMiLCAidml0ZS1zb2xpZC50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIi9Vc2Vycy9saXRlbmd1dC9Qcm9qZWN0cy9pdG9ueXgvYXBwcy9pdG9ub3hcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZmlsZW5hbWUgPSBcIi9Vc2Vycy9saXRlbmd1dC9Qcm9qZWN0cy9pdG9ueXgvYXBwcy9pdG9ub3gvdml0ZS5jb25maWcudHNcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfaW1wb3J0X21ldGFfdXJsID0gXCJmaWxlOi8vL1VzZXJzL2xpdGVuZ3V0L1Byb2plY3RzL2l0b255eC9hcHBzL2l0b25veC92aXRlLmNvbmZpZy50c1wiO2ltcG9ydCB7IGV4ZWNGaWxlU3luYyB9IGZyb20gXCJub2RlOmNoaWxkX3Byb2Nlc3NcIjtcbmltcG9ydCB7IGNyZWF0ZUhhc2ggfSBmcm9tIFwibm9kZTpjcnlwdG9cIjtcbmltcG9ydCB7IHJlc29sdmUgfSBmcm9tIFwibm9kZTpwYXRoXCI7XG5pbXBvcnQgeyBkZWZpbmVDb25maWcgfSBmcm9tIFwidml0ZVwiO1xuaW1wb3J0IHRhaWx3aW5kY3NzIGZyb20gXCJAdGFpbHdpbmRjc3MvcG9zdGNzc1wiO1xuaW1wb3J0IHJlYWN0IGZyb20gXCJAdml0ZWpzL3BsdWdpbi1yZWFjdFwiO1xuaW1wb3J0IHsgc29saWQgfSBmcm9tIFwiLi92aXRlLXNvbGlkXCI7XG5cbmNvbnN0IHBhY2thZ2VzID0gcmVzb2x2ZShfX2Rpcm5hbWUsIFwiLi4vLi4vcGFja2FnZXNcIik7XG5jb25zdCBhbGlhcyA9IFtcImNvbW1vblwiLCBcImVsZW1lbnRcIiwgXCJleGNhbGlkcmF3XCIsIFwibWF0aFwiLCBcInV0aWxzXCJdLmZsYXRNYXAoXG4gIChuYW1lKSA9PiB7XG4gICAgY29uc3Qgcm9vdCA9IHJlc29sdmUocGFja2FnZXMsIG5hbWUsIG5hbWUgPT09IFwiZXhjYWxpZHJhd1wiID8gXCIuXCIgOiBcInNyY1wiKTtcbiAgICByZXR1cm4gW1xuICAgICAge1xuICAgICAgICBmaW5kOiBuZXcgUmVnRXhwKGBeQGV4Y2FsaWRyYXcvJHtuYW1lfSRgKSxcbiAgICAgICAgcmVwbGFjZW1lbnQ6IHJlc29sdmUoXG4gICAgICAgICAgcm9vdCxcbiAgICAgICAgICBuYW1lID09PSBcImV4Y2FsaWRyYXdcIiA/IFwiaW5kZXgudHN4XCIgOiBcImluZGV4LnRzXCIsXG4gICAgICAgICksXG4gICAgICB9LFxuICAgICAge1xuICAgICAgICBmaW5kOiBuZXcgUmVnRXhwKGBeQGV4Y2FsaWRyYXcvJHtuYW1lfS8oLispJGApLFxuICAgICAgICByZXBsYWNlbWVudDogcm9vdCArIFwiLyQxXCIsXG4gICAgICB9LFxuICAgIF07XG4gIH0sXG4pO1xuXG4vKiogVGhlIGNoZWNrZWQtb3V0IGJyYW5jaCwgb3IgdGhlIHNob3J0IGNvbW1pdCB3aGVuIEhFQUQgaXMgZGV0YWNoZWQuICovXG5mdW5jdGlvbiBnaXRCcmFuY2goKSB7XG4gIGNvbnN0IGdpdCA9ICguLi5hcmdzOiBzdHJpbmdbXSkgPT5cbiAgICBleGVjRmlsZVN5bmMoXCJnaXRcIiwgYXJncywge1xuICAgICAgY3dkOiBfX2Rpcm5hbWUsXG4gICAgICBlbmNvZGluZzogXCJ1dGY4XCIsXG4gICAgICBzdGRpbzogW1wiaWdub3JlXCIsIFwicGlwZVwiLCBcImlnbm9yZVwiXSxcbiAgICB9KS50cmltKCk7XG4gIHRyeSB7XG4gICAgY29uc3QgYnJhbmNoID0gZ2l0KFwicmV2LXBhcnNlXCIsIFwiLS1hYmJyZXYtcmVmXCIsIFwiSEVBRFwiKTtcbiAgICByZXR1cm4gYnJhbmNoID09PSBcIkhFQURcIiA/IGdpdChcInJldi1wYXJzZVwiLCBcIi0tc2hvcnRcIiwgXCJIRUFEXCIpIDogYnJhbmNoO1xuICB9IGNhdGNoIHtcbiAgICByZXR1cm4gXCJcIjtcbiAgfVxufVxuXG5leHBvcnQgZGVmYXVsdCBkZWZpbmVDb25maWcoe1xuICBiYXNlOiBcIi4vXCIsXG4gIGRlZmluZToge1xuICAgIFwiaW1wb3J0Lm1ldGEuZW52LlZJVEVfSVRPTk9YX0JSQU5DSFwiOiBKU09OLnN0cmluZ2lmeShnaXRCcmFuY2goKSksXG4gIH0sXG4gIHBsdWdpbnM6IFtcbiAgICAvLyBUaGUgc2hlbGwgaXMgU29saWQgMi4gRXhjYWxpZHJhdyBzdGF5cyBSZWFjdCBhbmQgaXMgbW91bnRlZCBhcyBhblxuICAgIC8vIGlzbGFuZCBmcm9tIGAqLnJlYWN0LnRzeGAgZmlsZXMsIHNvIFJlYWN0IG9ubHkgc2VlcyB0aG9zZSBhbmQgdGhlXG4gICAgLy8gd29ya3NwYWNlIHBhY2thZ2VzLlxuICAgIHNvbGlkKHsgaW5jbHVkZTogL1xcL2FwcHNcXC9pdG9ub3hcXC8oc3JjfG9uZW5vdGUpXFwvLyB9KSxcbiAgICByZWFjdCh7IGluY2x1ZGU6IC8oXFwvcGFja2FnZXNcXC8uKlxcLltqdF1zeD98XFwucmVhY3RcXC50c3gpJC8gfSksXG4gICAge1xuICAgICAgbmFtZTogXCJpdG9ub3gtZGV2LWNzcFwiLFxuICAgICAgYXBwbHk6IFwic2VydmVcIixcbiAgICAgIHRyYW5zZm9ybUluZGV4SHRtbDoge1xuICAgICAgICBvcmRlcjogXCJwb3N0XCIsXG4gICAgICAgIGhhbmRsZXIoaHRtbCwgeyBzZXJ2ZXIgfSkge1xuICAgICAgICAgIGNvbnN0IGhhc2hlcyA9IFtcbiAgICAgICAgICAgIC4uLmh0bWwubWF0Y2hBbGwoLzxzY3JpcHQgdHlwZT1cIm1vZHVsZVwiPihbXFxzXFxTXSo/KTxcXC9zY3JpcHQ+L2cpLFxuICAgICAgICAgIF1cbiAgICAgICAgICAgIC5tYXAoXG4gICAgICAgICAgICAgIChbLCBzY3JpcHRdKSA9PlxuICAgICAgICAgICAgICAgIGAnc2hhMjU2LSR7Y3JlYXRlSGFzaChcInNoYTI1NlwiKVxuICAgICAgICAgICAgICAgICAgLnVwZGF0ZShzY3JpcHQpXG4gICAgICAgICAgICAgICAgICAuZGlnZXN0KFwiYmFzZTY0XCIpfSdgLFxuICAgICAgICAgICAgKVxuICAgICAgICAgICAgLmpvaW4oXCIgXCIpO1xuICAgICAgICAgIGNvbnN0IGFkZHJlc3MgPSBzZXJ2ZXI/Lmh0dHBTZXJ2ZXI/LmFkZHJlc3MoKTtcbiAgICAgICAgICBjb25zdCBzb2NrZXQgPVxuICAgICAgICAgICAgYWRkcmVzcyAmJiB0eXBlb2YgYWRkcmVzcyA9PT0gXCJvYmplY3RcIlxuICAgICAgICAgICAgICA/IGAgd3M6Ly8xMjcuMC4wLjE6JHthZGRyZXNzLnBvcnR9YFxuICAgICAgICAgICAgICA6IFwiXCI7XG4gICAgICAgICAgcmV0dXJuIGh0bWxcbiAgICAgICAgICAgIC5yZXBsYWNlKFwic2NyaXB0LXNyYyAnc2VsZidcIiwgYHNjcmlwdC1zcmMgJ3NlbGYnICR7aGFzaGVzfWApXG4gICAgICAgICAgICAucmVwbGFjZShcImNvbm5lY3Qtc3JjICdzZWxmJ1wiLCBgY29ubmVjdC1zcmMgJ3NlbGYnJHtzb2NrZXR9YCk7XG4gICAgICAgIH0sXG4gICAgICB9LFxuICAgIH0sXG4gIF0sXG4gIHJlc29sdmU6IHtcbiAgICBhbGlhczogW1xuICAgICAgeyBmaW5kOiBcIkBcIiwgcmVwbGFjZW1lbnQ6IHJlc29sdmUoX19kaXJuYW1lLCBcInNyY1wiKSB9LFxuICAgICAge1xuICAgICAgICBmaW5kOiBcIkBpdG9ub3gvb25lbm90ZVwiLFxuICAgICAgICByZXBsYWNlbWVudDogcmVzb2x2ZShwYWNrYWdlcywgXCJpdG9ub3gtb25lbm90ZS9zcmMvaW5kZXgudHNcIiksXG4gICAgICB9LFxuICAgICAge1xuICAgICAgICBmaW5kOiBcIkBpdG9ub3gvb25lbm90ZS9zeW5jLWRpZmZcIixcbiAgICAgICAgcmVwbGFjZW1lbnQ6IHJlc29sdmUocGFja2FnZXMsIFwiaXRvbm94LW9uZW5vdGUvc3JjL3N5bmMtZGlmZi50c1wiKSxcbiAgICAgIH0sXG4gICAgICAuLi5hbGlhcyxcbiAgICBdLFxuICAgIGRlZHVwZTogW1wicmVhY3RcIiwgXCJyZWFjdC1kb21cIiwgXCJzb2xpZC1qc1wiLCBcIkBzb2xpZGpzL3dlYlwiXSxcbiAgfSxcbiAgb3B0aW1pemVEZXBzOiB7IGV4Y2x1ZGU6IFtcIkB1aS1zZGsvY29yZVwiLCBcIkB1aS1zZGsvc29saWRcIl0gfSxcbiAgY3NzOiB7IHBvc3Rjc3M6IHsgcGx1Z2luczogW3RhaWx3aW5kY3NzKCldIH0gfSxcbiAgYnVpbGQ6IHsgdGFyZ2V0OiBcImNocm9tZTEzMFwiLCBvdXREaXI6IFwiZGlzdC9yZW5kZXJlclwiIH0sXG59KTtcbiIsICJjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZGlybmFtZSA9IFwiL1VzZXJzL2xpdGVuZ3V0L1Byb2plY3RzL2l0b255eC9hcHBzL2l0b25veFwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiL1VzZXJzL2xpdGVuZ3V0L1Byb2plY3RzL2l0b255eC9hcHBzL2l0b25veC92aXRlLXNvbGlkLnRzXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ltcG9ydF9tZXRhX3VybCA9IFwiZmlsZTovLy9Vc2Vycy9saXRlbmd1dC9Qcm9qZWN0cy9pdG9ueXgvYXBwcy9pdG9ub3gvdml0ZS1zb2xpZC50c1wiO2ltcG9ydCB7IHRyYW5zZm9ybUFzeW5jIH0gZnJvbSBcIkBiYWJlbC9jb3JlXCI7XG5pbXBvcnQgdHlwZSB7IFBsdWdpbiwgUm9sbHVwIH0gZnJvbSBcInZpdGVcIjtcblxuLyoqXG4gKiBDb21waWxlcyBOb3gncyBTb2xpZCAyIGNvbXBvbmVudHMgd2l0aCBTb2xpZCdzIEJhYmVsIGNvbXBpbGVyLlxuICpcbiAqIFRoZSBvZmZpY2lhbCBgQHNvbGlkanMvdml0ZS1wbHVnaW5gIG5lZWRzIFZpdGUgOCwgYW5kIHRoZSBFeGNhbGlkcmF3XG4gKiBwYWNrYWdlcyBzdGlsbCBidWlsZCB3aXRoIHRoaXMgcmVwbydzIFZpdGUuIFNvIHRoaXMgc21hbGwgcGx1Z2luIG9ubHlcbiAqIHRvdWNoZXMgdGhlIGFwcCdzIG93biBgLnRzeGAgZmlsZXM7IEV4Y2FsaWRyYXcsIHRoZSBwYWNrYWdlcywgYW5kIGFueVxuICogYCoucmVhY3QudHN4YCBpc2xhbmQga2VlcCBnb2luZyB0aHJvdWdoIHRoZSBSZWFjdCBKU1ggcGlwZWxpbmUuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBzb2xpZChvcHRpb25zOiB7IGluY2x1ZGU6IFJlZ0V4cCB9KTogUGx1Z2luIHtcbiAgcmV0dXJuIHtcbiAgICBuYW1lOiBcIml0b25veC1zb2xpZFwiLFxuICAgIGVuZm9yY2U6IFwicHJlXCIsXG4gICAgYXN5bmMgdHJhbnNmb3JtKGNvZGUsIGlkKSB7XG4gICAgICBjb25zdCBmaWxlID0gaWQuc3BsaXQoXCI/XCIpWzBdITtcbiAgICAgIGlmIChcbiAgICAgICAgIWZpbGUuZW5kc1dpdGgoXCIudHN4XCIpIHx8XG4gICAgICAgIGZpbGUuZW5kc1dpdGgoXCIucmVhY3QudHN4XCIpIHx8XG4gICAgICAgIGZpbGUuaW5jbHVkZXMoXCIvbm9kZV9tb2R1bGVzL1wiKSB8fFxuICAgICAgICAhb3B0aW9ucy5pbmNsdWRlLnRlc3QoZmlsZSlcbiAgICAgIClcbiAgICAgICAgcmV0dXJuIG51bGw7XG4gICAgICBjb25zdCByZXN1bHQgPSBhd2FpdCB0cmFuc2Zvcm1Bc3luYyhjb2RlLCB7XG4gICAgICAgIGZpbGVuYW1lOiBmaWxlLFxuICAgICAgICBiYWJlbHJjOiBmYWxzZSxcbiAgICAgICAgY29uZmlnRmlsZTogZmFsc2UsXG4gICAgICAgIHNvdXJjZU1hcHM6IHRydWUsXG4gICAgICAgIHByZXNldHM6IFtcbiAgICAgICAgICBbXG4gICAgICAgICAgICBcIkBiYWJlbC9wcmVzZXQtdHlwZXNjcmlwdFwiLFxuICAgICAgICAgICAgeyBvbmx5UmVtb3ZlVHlwZUltcG9ydHM6IGZhbHNlIH0sXG4gICAgICAgICAgXSxcbiAgICAgICAgXSxcbiAgICAgICAgcGx1Z2luczogW1xuICAgICAgICAgIFtcbiAgICAgICAgICAgIFwiQHNvbGlkanMvYmFiZWwtcGx1Z2luXCIsXG4gICAgICAgICAgICB7IG1vZHVsZU5hbWU6IFwiQHNvbGlkanMvd2ViXCIsIGdlbmVyYXRlOiBcImRvbVwiIH0sXG4gICAgICAgICAgXSxcbiAgICAgICAgXSxcbiAgICAgIH0pO1xuICAgICAgaWYgKCFyZXN1bHQ/LmNvZGUpIHJldHVybiBudWxsO1xuICAgICAgcmV0dXJuIHtcbiAgICAgICAgY29kZTogcmVzdWx0LmNvZGUsXG4gICAgICAgIG1hcDogcmVzdWx0Lm1hcCBhcyB1bmtub3duIGFzIFJvbGx1cC5Tb3VyY2VNYXBJbnB1dCxcbiAgICAgIH07XG4gICAgfSxcbiAgfTtcbn1cbiJdLAogICJtYXBwaW5ncyI6ICI7QUFBbVQsU0FBUyxvQkFBb0I7QUFDaFYsU0FBUyxrQkFBa0I7QUFDM0IsU0FBUyxlQUFlO0FBQ3hCLFNBQVMsb0JBQW9CO0FBQzdCLE9BQU8saUJBQWlCO0FBQ3hCLE9BQU8sV0FBVzs7O0FDTCtSLFNBQVMsc0JBQXNCO0FBV3pVLFNBQVMsTUFBTSxTQUFzQztBQUMxRCxTQUFPO0FBQUEsSUFDTCxNQUFNO0FBQUEsSUFDTixTQUFTO0FBQUEsSUFDVCxNQUFNLFVBQVUsTUFBTSxJQUFJO0FBQ3hCLFlBQU0sT0FBTyxHQUFHLE1BQU0sR0FBRyxFQUFFLENBQUM7QUFDNUIsVUFDRSxDQUFDLEtBQUssU0FBUyxNQUFNLEtBQ3JCLEtBQUssU0FBUyxZQUFZLEtBQzFCLEtBQUssU0FBUyxnQkFBZ0IsS0FDOUIsQ0FBQyxRQUFRLFFBQVEsS0FBSyxJQUFJO0FBRTFCLGVBQU87QUFDVCxZQUFNLFNBQVMsTUFBTSxlQUFlLE1BQU07QUFBQSxRQUN4QyxVQUFVO0FBQUEsUUFDVixTQUFTO0FBQUEsUUFDVCxZQUFZO0FBQUEsUUFDWixZQUFZO0FBQUEsUUFDWixTQUFTO0FBQUEsVUFDUDtBQUFBLFlBQ0U7QUFBQSxZQUNBLEVBQUUsdUJBQXVCLE1BQU07QUFBQSxVQUNqQztBQUFBLFFBQ0Y7QUFBQSxRQUNBLFNBQVM7QUFBQSxVQUNQO0FBQUEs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
