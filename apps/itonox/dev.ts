import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { createServer as createNetServer } from "node:net";
import { relative } from "node:path";
import { createServer } from "vite";

const root = import.meta.dirname;
const require = createRequire(import.meta.url);
const executable: string = require("electron");
const desktop = "dist/dev-desktop";
const host = "127.0.0.1";

/**
 * First port from `start` that nothing listens on, so several checkouts can
 * run side by side. Probed here because Vite's own fallback hangs under Bun.
 */
async function freePort(start: number) {
  for (let port = start; port < start + 50; port++) {
    const free = await new Promise<boolean>((resolve) => {
      const probe = createNetServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, host, () => probe.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new Error(`No free development port from ${start}.`);
}

const server = await createServer({
  root,
  server: { host, port: await freePort(5173), strictPort: true, cors: false },
});

let electron: ChildProcess | undefined;
let timer: ReturnType<typeof setTimeout>;
let pending = Promise.resolve();
let stopping = false;

function completion(child: ChildProcess) {
  return new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

async function stop() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  electron?.kill();
  await server.close();
}

async function rebuild() {
  if (stopping) return;
  for (const [entry, format, output] of [
    ["main.ts", "esm", "main.js"],
    ["preload.ts", "cjs", "preload.cjs"],
  ]) {
    const build = spawn(
      process.execPath,
      [
        "build",
        entry,
        "--target=node",
        "--packages=external",
        `--format=${format}`,
        `--outfile=${desktop}/${output}`,
      ],
      { cwd: root, stdio: "inherit" },
    );
    if (await completion(build)) throw new Error(`Could not build ${entry}.`);
  }

  if (stopping) return;
  if (electron) {
    const previous = electron;
    electron = undefined;
    const exited = completion(previous);
    previous.kill();
    await exited;
  }
  if (stopping) return;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ITONOX_DEV_URL: server.resolvedUrls?.local[0],
  };
  delete env.ELECTRON_RUN_AS_NODE;
  console.log("Launching Itonox development window.");
  const child = spawn(executable, [`${desktop}/main.js`], {
    cwd: root,
    env,
    stdio: "inherit",
  });
  electron = child;
  void completion(child)
    .then((code) => {
      if (electron !== child || stopping) return;
      electron = undefined;
      process.exitCode = code;
      return stop();
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
      return stop();
    });
}

function scheduleBuild() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    pending = pending.then(rebuild).catch(console.error);
  }, 100);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void stop());
}

try {
  await server.listen();
  server.printUrls();
  server.watcher.on("all", (_, file) => {
    const path = relative(root, file).replaceAll("\\", "/");
    if (
      path === "src/notes.ts" ||
      path === "onenote/service.ts" ||
      path === "onenote/types.ts" ||
      (/^[^/]+\.ts$/.test(path) && !/^(dev|start|vite\.config)\.ts$/.test(path))
    ) {
      scheduleBuild();
    }
  });
  pending = rebuild().catch(console.error);
  await pending;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
  await stop();
}
