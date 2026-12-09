import { createServer } from "vite";
const root = process.argv[2];
const server = await createServer({ root, logLevel: "info", server: { host: "127.0.0.1", port: 5299, strictPort: true } });
await server.listen();
// warm up modules
const r = await fetch("http://127.0.0.1:5299/"); await r.text();
for (const p of ["/src/renderer.tsx", "/src/App.tsx", "/src/styles/tailwind.css", "/src/ui/Button.tsx"]) { const t = await (await fetch("http://127.0.0.1:5299" + p)).text(); console.log(p, t.length, /import\.meta\.hot/.test(t)); }
const ws = new WebSocket("ws://127.0.0.1:5299/", "vite-hmr");
ws.onmessage = (e) => console.log("WS", String(e.data).slice(0, 400));
await new Promise((r) => setTimeout(r, 1000));
const fs = await import("node:fs");
const f = root + "/src/ui/Button.tsx";
const orig = fs.readFileSync(f, "utf8");
fs.writeFileSync(f, orig + "\n// hmr-test\n");
await new Promise((r) => setTimeout(r, 4000));
fs.writeFileSync(f, orig);
await new Promise((r) => setTimeout(r, 3000));
await server.close(); process.exit(0);
