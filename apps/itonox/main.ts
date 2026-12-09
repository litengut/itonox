import { app, BrowserWindow, ipcMain, shell, protocol, net } from "electron";
import { createLibrary } from "./library";
import type { ItonoxBridge } from "./bridge";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { publishDrawing } from "./onenote";
import { registerOneNoteIpc } from "./onenote/service";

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

app.setName("Itonox");
const appIcon = path.resolve(import.meta.dirname, "../../assets/icon.png");
const libraryUserData = app.getPath("userData");
const devUrl = !app.isPackaged && process.env.ITONOX_DEV_URL;
const devOrigin =
  devUrl && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(devUrl) ? devUrl : undefined;
if (devOrigin) {
  app.setPath("userData", path.join(app.getPath("appData"), "Itonox Dev"));
}
const library = createLibrary(libraryUserData);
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
ipcMain.handle("git:settings", () => queue(library.getSyncSettings));
ipcMain.handle(
  "git:configure",
  (_, settings: Parameters<ItonoxBridge["configureGit"]>[0]) =>
    queue(() => library.configure(settings)),
);
ipcMain.handle("git:sync", () => queue(library.sync));
ipcMain.handle("onenote:publish", (_, sectionPath, png) =>
  publishDrawing(sectionPath, png),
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
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 850,
    minHeight: 560,
    backgroundColor: "#080808",
    icon: appIcon,
    ...(process.platform === "darwin" && {
      titleBarStyle: "hidden",
      trafficLightPosition: { x: 12, y: 9 },
    }),
    webPreferences: {
      preload: path.join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.webContents.on("before-input-event", (_, input) => {
    const primary = process.platform === "darwin" ? input.meta : input.control;
    window.webContents.setIgnoreMenuShortcuts(
      primary && !input.alt && !input.shift && input.code === "KeyW",
    );
  });
  window.webContents.on("will-navigate", (event) => event.preventDefault());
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
    console.log("Itonox desktop window loaded."),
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
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
