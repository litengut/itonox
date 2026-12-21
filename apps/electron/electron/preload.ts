import { contextBridge, ipcRenderer } from "electron";
import { extensionChannel } from "@nox/core/mainExtensions";
import type { NoxBoot, NoxBridge } from "@nox/app/bridge";

function subscribe<T>(channel: string, listener: (payload: T) => void) {
  const receive = (_: Electron.IpcRendererEvent, payload: T) =>
    listener(payload);
  ipcRenderer.on(channel, receive);
  return () => {
    ipcRenderer.removeListener(channel, receive);
  };
}

const bridge: NoxBridge = {
  load: () => ipcRenderer.invoke("notes:load"),
  migrateNotes: () => ipcRenderer.invoke("notes:migrate"),
  save: (notes) => ipcRenderer.invoke("notes:save", notes),
  saveChanges: (changes) => ipcRenderer.invoke("notes:save-changes", changes),
  loadSpaces: () => ipcRenderer.invoke("spaces:load"),
  saveSpaces: (spaces) => ipcRenderer.invoke("spaces:save", spaces),
  migrateProperties: (migration) => ipcRenderer.invoke("properties:migrate", migration),
  loadPropertyConfig: () => ipcRenderer.invoke("properties:load"),
  savePropertyConfig: (config) => ipcRenderer.invoke("properties:save", config),
  loadPreferencesSync: () => ipcRenderer.sendSync("preferences:load-sync"),
  savePreferences: (prefs) => ipcRenderer.invoke("preferences:save", prefs),
  libraryFolder: () => ipcRenderer.invoke("library:location"),
  chooseLibraryFolder: () => ipcRenderer.invoke("library:choose"),
  revealLibraryFolder: () => ipcRenderer.invoke("library:reveal"),
  interactive: {
    compile: (request) => ipcRenderer.invoke("interactive:compile", request),
    writeAsset: (noteId, name, data) =>
      ipcRenderer.invoke("interactive:write-asset", noteId, name, data),
    removeAsset: (noteId, name) =>
      ipcRenderer.invoke("interactive:remove-asset", noteId, name),
    docs: (topic, query) => ipcRenderer.invoke("interactive:docs", topic, query),
    capture: (rect) => ipcRenderer.invoke("interactive:capture", rect),
  },

  ext: {
    invoke: (id, method, ...args) =>
      ipcRenderer.invoke(extensionChannel(id, method), ...args),
    on: (id, event, listener) => subscribe(extensionChannel(id, event), listener),
  },
  stopAgent: () => ipcRenderer.send("agent:stop"),
  agent: (request) => ipcRenderer.invoke("agent:run", request),
  index: (notes, vocabulary, model) =>
    ipcRenderer.invoke("agent:index", notes, vocabulary, model),
  onAgentEvent: (listener) => subscribe("agent:event", listener),
  onTool: (listener) => subscribe("agent:tool", listener),
  reply: (reply) => ipcRenderer.send("agent:reply", reply),
  setWindowButtonsVisible: (visible) =>
    ipcRenderer.send("window:buttons", visible),
  semantic: {
    status: () => ipcRenderer.invoke("semantic:status"),
    plan: (entries) => ipcRenderer.invoke("semantic:plan", entries),
    embed: (items) => ipcRenderer.invoke("semantic:embed", items),
    search: (query, options) => ipcRenderer.invoke("semantic:search", query, options),
    pull: () => ipcRenderer.invoke("semantic:pull"),
    onPullProgress: (listener) => subscribe("semantic:pull-progress", listener),
    clear: () => ipcRenderer.invoke("semantic:clear"),
  },
  log: (entry) => ipcRenderer.send("log:write", entry),
  revealLogs: () => ipcRenderer.invoke("logs:reveal"),
};

// Handed out once: the app claims it at startup, before any interactive
// note's code runs, so that code can't reach Git, the agent or the files.
let claimed = false;
contextBridge.exposeInMainWorld("noxClaim", () => {
  if (claimed) return null;
  claimed = true;
  return bridge;
});

// What public/boot.js needs for the first paint, and nothing more: interactive
// notes can read window globals, so the other preferences stay behind the bridge.
const saved = bridge.loadPreferencesSync() ?? {};
const boot: NoxBoot = {
  appearance: saved.appearance === "light" ? "light" : "dark",
  windowTint: saved.windowTint as NoxBoot["windowTint"],
};
contextBridge.exposeInMainWorld("noxBoot", boot);
