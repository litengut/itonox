import { spawn, type ChildProcess } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { relative, resolve } from "node:path";
import { createServer } from "vite";
import { buildDesktop } from "./buildDesktop";
import { ensureElectron } from "./ensureElectron";

const root = resolve(import.meta.dirname, "..");
const executable = ensureElectron();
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

// The config sets the root to packages/nox, where the shared UI lives.
const server = await createServer({
  configFile: resolve(root, "vite.config.ts"),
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

/**
 * Source files bundled into the main process and preload, from the last
 * successful build. Only changes to these relaunch Electron; everything else
 * is renderer code that Vite updates in place. A failed build keeps the
 * previous set, so fixing the broken file still triggers a rebuild.
 */
let mainInputs = new Set<string>();

async function rebuild() {
  if (stopping) return;
  mainInputs = await buildDesktop(desktop);
  // Vite only watches files the renderer imports; add the main-only ones.
  server.watcher.add([...mainInputs]);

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
    NOX_DEV_URL: server.resolvedUrls?.local[0],
  };
  delete env.ELECTRON_RUN_AS_NODE;
  console.log("Launching Nox development window.");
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
  // The Apple Maps addon's native sources aren't part of the JS bundle.
  server.watcher.add(resolve(root, "../../extensions/map/native"));
  server.printUrls();
  server.watcher.on("all", (_, file) => {
    const path = relative(root, file).replaceAll("\\", "/");
    // A new source file only matters once a bundled file imports it, and that
    // edit triggers the rebuild.
    if (
      mainInputs.has(resolve(file)) ||
      // Until a build succeeds there is no input list: retry on any edit.
      (!mainInputs.size && /\.tsx?$/.test(path) && !path.includes("node_modules")) ||
      /^\.\.\/\.\.\/extensions\/[^/]+\/.+\.(swift|mm)$/.test(path)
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
