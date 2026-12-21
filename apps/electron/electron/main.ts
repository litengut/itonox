import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  protocol,
  net,
} from "electron";
import {
  assertAssetName,
  assertNoteId,
  createLibrary,
  moveLibrary,
} from "@nox/library";
import type { NoxBridge } from "@nox/app/bridge";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadWindowState, trackWindowState } from "./windowState";
import { activateMainExtensions, previews, runBeforeQuit } from "./extensionHost";
import { builtinMainExtensions } from "./extensions";
import { initLogging, logger, registerLogIpc } from "./logger";
import { createSemanticIndex } from "./semantic";
import { z } from "zod";

// `nox:` serves the app and its assets. `itonox:` (the app's name before Nox) stays
// registered for `itonox://assets/...` links already saved in notes, and so
// the browser storage of the old `itonox://app` origin can be moved over.
const schemePrivileges = {
  standard: true,
  secure: true,
  supportFetchAPI: true,
  corsEnabled: true,
};
protocol.registerSchemesAsPrivileged([
  { scheme: "nox", privileges: schemePrivileges },
  { scheme: "itonox", privileges: schemePrivileges },
]);

app.setName("Nox");
// The app was called Itonox before. Keep its user-data directory so existing
// settings, the saved notes-folder location, and browser profiles carry over.
// NOX_USER_DATA (development builds only; ITONOX_USER_DATA still works) runs
// with separate settings and, through its library-location.json, a separate
// library: for testing.
const userDataOverride =
  !app.isPackaged && (process.env.NOX_USER_DATA || process.env.ITONOX_USER_DATA);
app.setPath(
  "userData",
  userDataOverride || path.join(app.getPath("appData"), "Itonox"),
);
// After the name is set: the logs folder (~/Library/Logs/Nox) is named after it.
initLogging();
registerLogIpc(
  (sender, frame) =>
    !!frame &&
    frame === sender.mainFrame &&
    BrowserWindow.fromWebContents(sender) !== null,
);
/** Where the macOS traffic lights sit: inside the sidebar's title bar. */
const trafficLightPosition = { x: 12, y: 16 };
const appIcon = path.resolve(import.meta.dirname, "../../assets/icon.png");
const libraryUserData = app.getPath("userData");
/** Remembers the notes folder chosen in Settings. */
const libraryLocationFile = path.join(libraryUserData, "library-location.json");
/** The notes library defaults to a visible folder in the user's Documents. */
function loadLibraryFolder() {
  try {
    const saved: unknown = JSON.parse(
      readFileSync(libraryLocationFile, "utf8"),
    );
    const folder = (saved as { path?: unknown } | null)?.path;
    if (typeof folder === "string" && path.isAbsolute(folder)) return folder;
  } catch {}
  return path.join(app.getPath("documents"), "Nox");
}
let libraryFolder = loadLibraryFolder();
const devUrl = !app.isPackaged && process.env.NOX_DEV_URL;
const devOrigin =
  devUrl && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(devUrl) ? devUrl : undefined;

/** Git branch of the checkout this unpackaged build runs from. */
function checkoutBranch() {
  if (app.isPackaged) return undefined;
  const override = (process.env.NOX_BRANCH ?? process.env.ITONOX_BRANCH)?.trim();
  if (override) return override;
  try {
    const branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: import.meta.dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    }).trim();
    return branch && branch !== "HEAD" ? branch : undefined;
  } catch {
    return undefined;
  }
}
const branch = checkoutBranch();

// Each branch gets its own Chromium profile so checkouts of different branches
// can run side by side without contending for the same localStorage database.
// The notes library stays shared in `libraryFolder`.
const profileBase = devOrigin
  ? path.join(app.getPath("appData"), "Itonox Dev")
  : app.getPath("userData");
const branchProfile =
  branch && branch !== "main"
    ? `${profileBase} (${branch.replace(/[^\w.-]+/g, "-")})`
    : profileBase;
if (branchProfile !== profileBase && !existsSync(branchProfile)) {
  try {
    // Start new branch profiles with the base profile's settings.
    cpSync(
      path.join(profileBase, "Local Storage"),
      path.join(branchProfile, "Local Storage"),
      { recursive: true },
    );
  } catch {}
}
if (branchProfile !== app.getPath("userData")) {
  app.setPath("userData", branchProfile);
}
let library = createLibrary(libraryUserData, libraryFolder);
let operations = Promise.resolve();
function queue<T>(operation: () => Promise<T>) {
  const pending = operations.then(operation);
  operations = pending.then(
    () => {},
    () => {},
  );
  return pending;
}
type Library = ReturnType<typeof createLibrary>;
type LibraryMethod = {
  [K in keyof Library]: Library[K] extends (
    ...args: never[]
  ) => Promise<unknown>
    ? K
    : never;
}[keyof Library];
/**
 * Runs `library[method]` through the write queue. The method is looked up on
 * each call, because choosing another notes folder replaces `library`.
 */
function handleLibrary<K extends LibraryMethod>(channel: string, method: K) {
  ipcMain.handle(channel, (_, data: unknown) =>
    queue(() => (library[method] as (data: unknown) => Promise<unknown>)(data)),
  );
}

const libraryChannels = {
  "notes:load": "load",
  "notes:migrate": "migrateNotes",
  "notes:save": "save",
  "notes:save-changes": "saveChanges",
  "spaces:load": "loadSpaces",
  "spaces:save": "saveSpaces",
  "properties:migrate": "migrateProperties",
  "properties:load": "loadPropertyConfig",
  "properties:save": "savePropertyConfig",
  "preferences:save": "savePreferences",
} as const satisfies Record<string, LibraryMethod>;
for (const [channel, method] of Object.entries(libraryChannels))
  handleLibrary(channel, method);
ipcMain.on("preferences:load-sync", (event) => {
  event.returnValue = library.loadPreferencesSync();
});
ipcMain.handle("library:location", () => libraryFolder);
ipcMain.handle("library:reveal", () => shell.openPath(libraryFolder));
ipcMain.handle("library:choose", async (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  const options: Electron.OpenDialogOptions = {
    title: "Choose notes folder",
    buttonLabel: "Use folder",
    defaultPath: path.dirname(libraryFolder),
    properties: ["openDirectory", "createDirectory"],
  };
  const picked = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  const target = picked.filePaths[0];
  if (picked.canceled || !target) return { canceled: true as const };
  return queue(async () => {
    const result = await moveLibrary(libraryFolder, target);
    if (result !== "unchanged") {
      await fs.writeFile(
        libraryLocationFile,
        JSON.stringify({ path: target }, null, 2) + "\n",
        { mode: 0o600 },
      );
      libraryFolder = target;
      library = createLibrary(libraryUserData, libraryFolder);
    }
    return { canceled: false as const, path: libraryFolder, result };
  });
});
activateMainExtensions(builtinMainExtensions, {
  userData: libraryUserData,
  library: () => library,
  queue,
  logger,
});

const capturePart = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive().max(10000),
  height: z.number().positive().max(10000),
});
ipcMain.handle(
  "interactive:compile",
  async (_, request: Parameters<NoxBridge["interactive"]["compile"]>[0]) => {
    const { compileInteractive } = await import("@nox/interactive/compile");
    return compileInteractive({
      source: z.string().max(2_000_000).parse(request?.source),
      globals: z.array(z.string().max(80)).max(4000).parse(request?.globals),
      theme: z.string().max(200_000).parse(request?.theme),
      mode: z.enum(["module", "block"]).optional().parse(request?.mode),
    });
  },
);
ipcMain.handle(
  "interactive:write-asset",
  (_, noteId: unknown, name: unknown, data: unknown) => {
    if (!(data instanceof Uint8Array))
      throw new Error("Asset data must be bytes.");
    if (data.byteLength > 20 * 1024 * 1024)
      throw new Error("Assets can be at most 20 MB.");
    return queue(() =>
      library.writeAsset(
        assertNoteId(z.string().min(1).parse(noteId)),
        assertAssetName(z.string().parse(name)),
        data,
      ),
    );
  },
);
ipcMain.handle(
  "interactive:remove-asset",
  (_, noteId: unknown, name: unknown) =>
    queue(() =>
      library.removeAsset(
        assertNoteId(z.string().min(1).parse(noteId)),
        assertAssetName(z.string().parse(name)),
      ),
    ),
);
ipcMain.handle(
  "interactive:docs",
  async (_, topic: unknown, query: unknown) => {
    const { readUiDocs } = await import("@nox/interactive/docs");
    return readUiDocs(
      z.string().max(80).optional().parse(topic ?? undefined),
      z.string().max(160).optional().parse(query ?? undefined),
    );
  },
);
ipcMain.handle("interactive:capture", async ({ sender }, rect: unknown) => {
  const { x, y, width, height } = capturePart.parse(rect);
  const image = await sender.capturePage({
    x: Math.max(0, Math.round(x)),
    y: Math.max(0, Math.round(y)),
    width: Math.round(width),
    height: Math.round(height),
  });
  return image.toPNG().toString("base64");
});

const agentRuns = new Map<number, AbortController>();

ipcMain.handle(
  "agent:run",
  async ({ sender }, request: Parameters<NoxBridge["agent"]>[0]) => {
    if (agentRuns.has(sender.id))
      throw new Error("An agent already has a running request.");
    const senderId = sender.id;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    agentRuns.set(senderId, controller);
    sender.once("destroyed", cancel);
    try {
      const [{ runAssistant }, { agentInstructions }] = await Promise.all([
        import("@nox/ai/runner"),
        import("@nox/agent/tools"),
      ]);
      return await runAssistant(sender, request, agentInstructions, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return { stopped: true };
      throw error;
    } finally {
      sender.removeListener("destroyed", cancel);
      agentRuns.delete(senderId);
    }
  },
);

ipcMain.on("window:buttons", (event, visible) => {
  if (process.platform !== "darwin") return;
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window) return;
  window.setWindowButtonVisibility(!!visible);
  // Showing the buttons again resets them to the default macOS position, so
  // put them back where the sidebar's title bar expects them.
  if (visible) window.setWindowButtonPosition(trafficLightPosition);
});
ipcMain.on("agent:stop", ({ sender }) => agentRuns.get(sender.id)?.abort());
ipcMain.handle(
  "agent:index",
  async (
    { sender },
    notes: Parameters<NoxBridge["index"]>[0],
    vocabulary: Parameters<NoxBridge["index"]>[1],
    model: Parameters<NoxBridge["index"]>[2],
  ) => {
    const { indexNotes } = await import("@nox/agent/indexing");
    const controller = new AbortController();
    const cancel = () => controller.abort();
    sender.once("destroyed", cancel);
    try {
      return await indexNotes(
        sender,
        notes,
        Array.isArray(vocabulary) ? vocabulary : [],
        model,
        controller.signal,
      );
    } finally {
      sender.removeListener("destroyed", cancel);
    }
  },
);

const legacyStoragePath = "/__storage-move";
/**
 * The packaged app used to load from `itonox://app`, and browser storage
 * belongs to an origin, so `nox://app` would start without the session, the
 * palette's memory and interactive notes' device-only state. Copy the old
 * origin's localStorage over once per profile (keys already set on the new
 * origin win). public/boot.js then renames the `itonox`-prefixed keys.
 */
async function moveLegacyStorage() {
  const done = path.join(app.getPath("userData"), "storage-moved-to-nox");
  if (existsSync(done)) return;
  const window = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  try {
    await window.loadURL(`itonox://app${legacyStoragePath}`);
    const entries: unknown = await window.webContents.executeJavaScript(
      "Object.entries(localStorage)",
    );
    if (Array.isArray(entries) && entries.length) {
      await window.loadURL(`nox://app${legacyStoragePath}`);
      await window.webContents.executeJavaScript(
        `for (const [key, value] of ${JSON.stringify(entries)})
           if (localStorage.getItem(key) === null) localStorage.setItem(key, value);`,
      );
    }
    await fs.writeFile(done, "");
    logger.info(`Moved ${Array.isArray(entries) ? entries.length : 0} storage keys to nox://app.`);
  } catch (error) {
    logger.warn("Could not move browser storage from itonox://app:", error);
  } finally {
    window.destroy();
  }
}
let legacyStorageMove: Promise<void> | undefined;
const legacyStorageMoved = () => (legacyStorageMove ??= moveLegacyStorage());

function open() {
  const minimum = { width: 850, height: 560 };
  const saved = loadWindowState(minimum);
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    ...saved?.bounds,
    minWidth: minimum.width,
    minHeight: minimum.height,
    backgroundColor: "#080808",
    // Shown on first paint, so launch opens on the space's gradient (painted
    // by public/boot.js) rather than a flash of the solid background.
    show: false,
    icon: appIcon,
    title: branch ? `Nox (${branch})` : "Nox",
    ...(process.platform === "darwin" && {
      titleBarStyle: "hidden",
      trafficLightPosition,
    }),
    webPreferences: {
      preload: path.join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  let shown = false;
  const reveal = () => {
    if (shown || window.isDestroyed()) return;
    shown = true;
    // maximize() also shows the window.
    if (saved?.maximized && !saved.fullScreen) window.maximize();
    else window.show();
    if (saved?.fullScreen) window.setFullScreen(true);
  };
  window.once("ready-to-show", reveal);
  setTimeout(reveal, 3000);
  trackWindowState(window);
  window.webContents.on("before-input-event", (_, input) => {
    const primary = process.platform === "darwin" ? input.meta : input.control;
    window.webContents.setIgnoreMenuShortcuts(
      primary &&
        !input.alt &&
        ((!input.shift && input.code === "KeyW") ||
          (input.shift && (input.code === "KeyR" || input.code === "KeyE"))),
    );
  });
  // Block navigation away from the app, but let Vite's dev client reload the
  // page (a reload of the same URL arrives here as a navigation too).
  window.webContents.on("will-navigate", (event) => {
    if (devOrigin && new URL(event.url).origin === new URL(devOrigin).origin)
      return;
    event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("preload-error", (_, file, error) =>
    logger.error("Preload failed:", file, error),
  );
  // Renderer errors reach the log through src/app/log.ts; in development,
  // also echo Vite's messages to the terminal.
  if (devOrigin) {
    window.webContents.on("console-message", ({ message }) => {
      if (message.startsWith("[vite]")) logger.debug(message);
    });
  }
  window.webContents.on("did-fail-load", (_, code, description, url) =>
    logger.error(`Window failed to load ${url}: ${description} (${code})`),
  );
  window.webContents.on("did-finish-load", () =>
    logger.info("Nox desktop window loaded."),
  );
  const startUrl = devOrigin ?? "nox://app/index.html";
  void (devOrigin ? window.webContents.session.clearCache() : legacyStorageMoved())
    .then(() => window.loadURL(startUrl))
    .catch(console.error);
}

app.whenReady().then(() => {
  if (process.platform === "darwin") app.dock?.setIcon(appIcon);
  const dist = path.resolve(import.meta.dirname, "../renderer");
  const serveLocalFile = async (filePath: string) => {
    const response = await net.fetch(pathToFileURL(filePath).href);
    const headers = new Headers(response.headers);
    // Allow the opaque-origin sandboxed iframe (`Origin: null`) to load
    // `nox://app/*` ES modules/styles and `nox://node/*` assets.
    headers.set("Access-Control-Allow-Origin", "*");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
  const handleScheme = async (request: Request) => {
    const url = new URL(request.url);
    // A blank page on the app's origin, for moveLegacyStorage.
    if (url.hostname === "app" && url.pathname === legacyStoragePath)
      return new Response("<!doctype html><title>Nox</title>", {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    // nox://preview/<token>/: an extension's preview page (see servePreview).
    if (url.hostname === "preview") {
      const html = previews.get(url.pathname.split("/")[1] ?? "");
      if (html === undefined || !/^\/[^/]+\/$/.test(url.pathname))
        return new Response(null, { status: 404 });
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy":
            "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' data:; img-src data: blob: https:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'",
        },
      });
    }
    // nox://assets/<sha256>.<ext>: a shared asset in `notes/assets/`.
    if (url.hostname === "assets") {
      const [name, ...rest] = url.pathname
        .split("/")
        .filter(Boolean)
        .map(decodeURIComponent);
      if (!name || rest.length) return new Response(null, { status: 404 });
      try {
        return await serveLocalFile(library.sharedAssetPath(name));
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    // nox://node/<note id>/assets/<name>: an interactive note's asset.
    if (url.hostname === "node") {
      const [id, folder, name, ...rest] = url.pathname
        .split("/")
        .filter(Boolean)
        .map(decodeURIComponent);
      if (!id || folder !== "assets" || !name || rest.length)
        return new Response(null, { status: 404 });
      try {
        return await serveLocalFile(library.assetPath(id, name));
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    const file = path.resolve(dist, "." + decodeURIComponent(url.pathname));
    if (url.hostname !== "app" || !file.startsWith(dist + path.sep))
      return new Response(null, { status: 404 });
    return serveLocalFile(file);
  };
  protocol.handle("nox", handleScheme);
  // Links saved before the rename still say `itonox://assets/...`.
  protocol.handle("itonox", handleScheme);
  open();
});
app.on("activate", () => {
  if (!BrowserWindow.getAllWindows().length) open();
});
  /** Local semantic search index (kept in userData, outside the synced library). */
  const semantic = createSemanticIndex(app.getPath("userData"));
  ipcMain.handle("semantic:status", () => semantic.status());
  ipcMain.handle(
    "semantic:plan",
    (_, entries: Parameters<NoxBridge["semantic"]["plan"]>[0]) =>
      semantic.plan(Array.isArray(entries) ? entries : []),
  );
  ipcMain.handle(
    "semantic:embed",
    (_, items: Parameters<NoxBridge["semantic"]["embed"]>[0]) =>
      semantic.embed(Array.isArray(items) ? items : []),
  );
  ipcMain.handle(
    "semantic:search",
    (
      _,
      query: string,
      options?: Parameters<NoxBridge["semantic"]["search"]>[1],
    ) => semantic.search(typeof query === "string" ? query : "", options),
  );
  ipcMain.handle("semantic:pull", ({ sender }) =>
    semantic.pull((progress) => {
      if (!sender.isDestroyed()) sender.send("semantic:pull-progress", progress);
    }),
  );
  ipcMain.handle("semantic:clear", () => semantic.clear());

// Let extensions finish their work (Git commits the last edits). Bounded so a
// slow or broken extension never blocks quitting.
let quitTasksDone = false;
app.on("before-quit", (event) => {
  if (quitTasksDone) return;
  quitTasksDone = true;
  event.preventDefault();
  void Promise.allSettled([runBeforeQuit(queue), semantic.dispose()]).finally(() =>
    app.quit(),
  );
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
