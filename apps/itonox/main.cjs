const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  protocol,
  net,
} = require("electron");
const { createLibrary } = require("./library.cjs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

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
const library = createLibrary(app.getPath("userData"));
let operations = Promise.resolve();
function queue(operation) {
  const pending = operations.then(operation);
  operations = pending.catch(() => {});
  return pending;
}
ipcMain.handle("notes:load", () => queue(library.load));
ipcMain.handle("notes:save", (_, notes) => queue(() => library.save(notes)));
ipcMain.handle("notes:save-changes", (_, changes) =>
  queue(() => library.saveChanges(changes)),
);
ipcMain.handle("git:settings", () => queue(library.getSyncSettings));
ipcMain.handle("git:configure", (_, settings) =>
  queue(() => library.configure(settings)),
);
ipcMain.handle("git:sync", () => queue(library.sync));

const agentRuns = new Map();

ipcMain.handle("agent:run", async ({ sender }, request) => {
  if (agentRuns.has(sender.id))
    throw new Error("Codex already has a running request.");
  const senderId = sender.id;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  agentRuns.set(senderId, controller);
  sender.once("destroyed", cancel);
  try {
    const { runAssistant } = await import("./agent.mjs");
    return await runAssistant(sender, request, controller.signal);
  } catch (error) {
    if (controller.signal.aborted) return { stopped: true };
    throw error;
  } finally {
    sender.removeListener("destroyed", cancel);
    agentRuns.delete(senderId);
  }
});

ipcMain.on("agent:stop", ({ sender }) => agentRuns.get(sender.id)?.abort());
ipcMain.handle("agent:index", async (_, notes) => {
  const { indexNotes } = await import("./agent.mjs");
  return indexNotes(notes);
});

function open() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 850,
    minHeight: 560,
    backgroundColor: "#080808",
    ...(process.platform === "darwin" && {
      titleBarStyle: "hidden",
      trafficLightPosition: { x: 12, y: 9 },
    }),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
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
  window.webContents.on("did-finish-load", () =>
    console.log("Itonox desktop window loaded."),
  );
  void window.loadURL("itonox://app/index.html").catch(console.error);
}

app.whenReady().then(() => {
  const dist = path.resolve(__dirname, "dist");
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
