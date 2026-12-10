import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  protocol,
  net,
} from "electron";
import { createLibrary, moveLibrary } from "./library";
import type { ItonoxBridge } from "./bridge";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { publishDrawing } from "./onenote";
import { registerOneNoteIpc } from "./onenote/service";
import { exportHtmlToPdf } from "./pdfExport";
import { loadWindowState, trackWindowState } from "./windowState";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "itonox",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

app.setName("Nox");
// The app was called Itonox before. Keep its user-data directory so existing
// settings, the saved notes-folder location, and browser profiles carry over.
app.setPath("userData", path.join(app.getPath("appData"), "Itonox"));
/** Where the macOS traffic lights sit: inside the sidebar's title bar. */
const trafficLightPosition = { x: 12, y: 16 };
const appIcon = path.resolve(import.meta.dirname, "../../assets/icon.png");
const libraryUserData = app.getPath("userData");
/** Remembers the notes folder chosen in Settings. */
const libraryLocationFile = path.join(libraryUserData, "library-location.json");
/** The notes library defaults to a visible folder in the user's Documents. */
function loadLibraryFolder() {
  try {
    const saved: unknown = JSON.parse(readFileSync(libraryLocationFile, "utf8"));
    const folder = (saved as { path?: unknown } | null)?.path;
    if (typeof folder === "string" && path.isAbsolute(folder)) return folder;
  } catch {}
  const legacy = path.join(app.getPath("documents"), "Itonox");
  return existsSync(legacy) ? legacy : path.join(app.getPath("documents"), "Nox");
}
let libraryFolder = loadLibraryFolder();
const devUrl = !app.isPackaged && process.env.ITONOX_DEV_URL;
const devOrigin =
  devUrl && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(devUrl) ? devUrl : undefined;

/** Git branch of the checkout this unpackaged build runs from. */
function checkoutBranch() {
  if (app.isPackaged) return undefined;
  const override = process.env.ITONOX_BRANCH?.trim();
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
ipcMain.handle("notes:load", () => queue(library.load));
ipcMain.handle("notes:save", (_, notes: Parameters<ItonoxBridge["save"]>[0]) =>
  queue(() => library.save(notes)),
);
ipcMain.handle(
  "notes:save-changes",
  (_, changes: Parameters<ItonoxBridge["saveChanges"]>[0]) =>
    queue(() => library.saveChanges(changes)),
);
ipcMain.handle("spaces:load", () => queue(library.loadSpaces));
ipcMain.handle(
  "spaces:save",
  (_, spaces: Parameters<ItonoxBridge["saveSpaces"]>[0]) =>
    queue(() => library.saveSpaces(spaces)),
);
ipcMain.handle("tags:load", () => queue(library.loadTags));
ipcMain.handle(
  "tags:save",
  (_, tags: Parameters<ItonoxBridge["saveTags"]>[0]) =>
    queue(() => library.saveTags(tags)),
);
ipcMain.on("preferences:load-sync", (event) => {
  event.returnValue = library.loadPreferencesSync();
});
ipcMain.handle(
  "preferences:save",
  (_, prefs: Parameters<ItonoxBridge["savePreferences"]>[0]) =>
    queue(() => library.savePreferences(prefs)),
);
ipcMain.handle("git:settings", () => queue(library.getSyncSettings));
ipcMain.handle(
  "git:configure",
  (_, settings: Parameters<ItonoxBridge["configureGit"]>[0]) =>
    queue(() => library.configure(settings)),
);
ipcMain.handle("git:sync", () => queue(library.sync));
ipcMain.handle("git:status", () => queue(library.syncStatus));
ipcMain.handle(
  "git:log",
  (_, options: Parameters<ItonoxBridge["gitLog"]>[0]) =>
    queue(() => library.history(options)),
);
ipcMain.handle("git:auto-commit", () => queue(library.autoCommit));
// Network only; it reads no library files, so it skips the write queue.
ipcMain.handle(
  "git:test",
  (_, settings: Parameters<ItonoxBridge["testGit"]>[0]) =>
    library.testRemote(settings),
);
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
ipcMain.handle("onenote:publish", (_, sectionPath, png) =>
  publishDrawing(sectionPath, png),
);
ipcMain.handle(
  "pdf:export",
  (event, request: Parameters<ItonoxBridge["exportPdf"]>[0]) =>
    exportHtmlToPdf(BrowserWindow.fromWebContents(event.sender), request),
);
registerOneNoteIpc(ipcMain, libraryUserData);

const agentRuns = new Map<number, AbortController>();

ipcMain.handle(
  "agent:run",
  async ({ sender }, request: Parameters<ItonoxBridge["agent"]>[0]) => {
    if (agentRuns.has(sender.id))
      throw new Error("Claude already has a running request.");
    const senderId = sender.id;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    agentRuns.set(senderId, controller);
    sender.once("destroyed", cancel);
    try {
      const { runAssistant } = await import("./claude");
      return await runAssistant(sender, request, controller.signal);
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
    _,
    notes: Parameters<ItonoxBridge["index"]>[0],
    vocabulary: Parameters<ItonoxBridge["index"]>[1],
  ) => {
    const { indexNotes } = await import("./claude");
    return indexNotes(notes, Array.isArray(vocabulary) ? vocabulary : []);
  },
);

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
    console.error("Preload failed:", file, error),
  );
  if (devOrigin) {
    window.webContents.on("console-message", ({ level, message }) => {
      if (level === "error" || message.startsWith("[vite]"))
        console.log(message);
    });
  }
  window.webContents.on("did-finish-load", () =>
    console.log("Nox desktop window loaded."),
  );
  void window
    .loadURL(devOrigin ?? "itonox://app/index.html")
    .catch(console.error);
}

app.whenReady().then(() => {
  if (process.platform === "darwin") app.dock?.setIcon(appIcon);
  const dist = path.resolve(import.meta.dirname, "../renderer");
  protocol.handle("itonox", (request) => {
    const url = new URL(request.url);
    const file = path.resolve(dist, "." + decodeURIComponent(url.pathname));
    if (url.hostname !== "app" || !file.startsWith(dist + path.sep))
      return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
  open();
});
app.on("activate", () => {
  if (!BrowserWindow.getAllWindows().length) open();
});
// Commit the last edits before quitting so local history has them. Bounded
// so a slow or broken Git never blocks quitting.
let committedBeforeQuit = false;
app.on("before-quit", (event) => {
  if (committedBeforeQuit) return;
  committedBeforeQuit = true;
  event.preventDefault();
  const commit = queue(() => library.autoCommit()).catch(() => {});
  const limit = new Promise((resolve) => setTimeout(resolve, 5000));
  void Promise.race([commit, limit]).finally(() => app.quit());
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
