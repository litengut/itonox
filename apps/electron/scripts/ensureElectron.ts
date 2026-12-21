/**
 * Makes sure Electron's binary is installed and returns its path.
 *
 * Electron's own install script downloads a zip and writes `path.txt` only
 * after the whole archive is extracted. An install cut short (a killed
 * `bun install`, a timeout, no network) leaves `dist/` half-written without
 * `path.txt`, and every later `require("electron")` throws "Electron failed to
 * install correctly". This checks the install, clears a partial one, runs the
 * installer to completion, and verifies the result, so `dev` and `start` heal
 * a broken worktree on their own.
 *
 * Run directly (`bun ensureElectron.ts`) it installs and reports; the root
 * postinstall uses that, without failing `bun install` when offline.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);

function platformPath() {
  switch (process.platform) {
    case "darwin":
      return "Electron.app/Contents/MacOS/Electron";
    case "win32":
      return "electron.exe";
    default:
      return "electron";
  }
}

function read(file: string) {
  try {
    return readFileSync(file, "utf-8");
  } catch {
    return undefined;
  }
}

/** The installed executable, or undefined when the install is missing or partial. */
function installed(root: string, version: string) {
  const executable = join(root, "dist", platformPath());
  const ok =
    read(join(root, "dist", "version"))?.trim().replace(/^v/, "") === version &&
    read(join(root, "path.txt")) === platformPath() &&
    existsSync(executable);
  return ok ? executable : undefined;
}

export function ensureElectron(): string {
  const root = dirname(require.resolve("electron/package.json"));
  const { version } = JSON.parse(read(join(root, "package.json"))!) as {
    version: string;
  };
  const ready = installed(root, version);
  if (ready) return ready;

  let failure = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    // Start from a clean slate: a half-extracted dist can't be resumed.
    rmSync(join(root, "dist"), { recursive: true, force: true });
    rmSync(join(root, "path.txt"), { force: true });
    console.log(
      `[electron] Installing Electron ${version}${attempt > 1 ? " (retry)" : ""}…`,
    );
    const env = { ...process.env };
    delete env.ELECTRON_SKIP_BINARY_DOWNLOAD;
    const result = spawnSync(process.execPath, [join(root, "install.js")], {
      cwd: root,
      env,
      stdio: "inherit",
    });
    const executable = installed(root, version);
    if (executable) {
      console.log(`[electron] Electron ${version} is ready.`);
      return executable;
    }
    failure = result.error
      ? result.error.message
      : `install.js exited with ${result.status ?? result.signal}`;
  }
  throw new Error(
    `Electron ${version} could not be installed (${failure}). Check the network ` +
      `connection and run \`bun run --cwd apps/electron install:electron\`.`,
  );
}

if (import.meta.main) {
  try {
    ensureElectron();
  } catch (error) {
    console.error(`[electron] ${(error as Error).message}`);
    // As postinstall, don't fail the whole install; `dev`/`start` retry.
    process.exitCode = process.argv.includes("--strict") ? 1 : 0;
  }
}
