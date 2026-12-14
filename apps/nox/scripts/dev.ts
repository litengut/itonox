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
  await buildDesktop(desktop);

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
  // Vite only watches files the renderer imports; these packages are bundled
  // into the main process too, so watch them for main rebuilds.
  server.watcher.add([
    ...["agent", "core", "interactive", "library", "notes"].map((name) =>
      resolve(root, "../../packages", `itonox-${name}`),
    ),
    resolve(root, "../../extensions"),
  ]);
  server.printUrls();
  server.watcher.on("all", (_, file) => {
    const path = relative(root, file).replaceAll("\\", "/");
    // Rebuild the main process for its own sources and the packages it bundles
    // (renderer-only ui/ and renderer/ folders and tests excluded).
    if (
      /^electron\/.+\.ts$/.test(path) ||
      ((/^\.\.\/\.\.\/packages\/itonox-(agent|core|interactive|library|notes)\/.+\.ts$/.test(path) ||
        /^\.\.\/\.\.\/extensions\/[^/]+\/.+\.ts$/.test(path)) &&
        !/\/(ui|renderer|tests|node_modules)\/|\.test\.ts$/.test(path))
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
