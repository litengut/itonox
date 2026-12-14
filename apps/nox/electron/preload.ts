import { contextBridge, ipcRenderer } from "electron";
import type { ItonoxBridge } from "./bridge";

/** `ext:<id>:<name>`; names are checked so a call can't reach other channels. */
function extensionChannel(id: string, name: string) {
  const valid = /^[a-z][a-z0-9-]{0,63}$/;
  if (!valid.test(id) || !valid.test(name))
    throw new Error(`Invalid extension channel: ${id}:${name}`);
  return `ext:${id}:${name}`;
}

function subscribe<T>(channel: string, listener: (payload: T) => void) {
  const receive = (_: Electron.IpcRendererEvent, payload: T) =>
    listener(payload);
  ipcRenderer.on(channel, receive);
  return () => {
    ipcRenderer.removeListener(channel, receive);
  };
}

const bridge: ItonoxBridge = {
  load: () => ipcRenderer.invoke("notes:load"),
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
  publishDrawing: (path, png) => ipcRenderer.invoke("onenote:publish", path, png),
  components: {
    load: () => ipcRenderer.invoke("components:load"),
    save: (component) => ipcRenderer.invoke("components:save", component),
    remove: (name) => ipcRenderer.invoke("components:remove", name),
  },
  interactive: {
    compile: (request) => ipcRenderer.invoke("interactive:compile", request),
    writeAsset: (noteId, name, data) =>
      ipcRenderer.invoke("interactive:write-asset", noteId, name, data),
    removeAsset: (noteId, name) =>
      ipcRenderer.invoke("interactive:remove-asset", noteId, name),
    docs: (topic, query) => ipcRenderer.invoke("interactive:docs", topic, query),
    capture: (rect) => ipcRenderer.invoke("interactive:capture", rect),
  },
  oneNote: {
    getState: () => ipcRenderer.invoke("onenote:state"),
    saveConfig: (cfg) => ipcRenderer.invoke("onenote:save-config", cfg),
    signIn: (resource) => ipcRenderer.invoke("onenote:sign-in", resource),
    cancelSignIn: () => ipcRenderer.send("onenote:cancel-sign-in"),
    signOut: () => ipcRenderer.invoke("onenote:sign-out"),
    discoverNotebooks: () => ipcRenderer.invoke("onenote:discover"),
    selectNotebooks: (ids) => ipcRenderer.invoke("onenote:select", ids),
    listSyncSections: () => ipcRenderer.invoke("onenote:list-sections"),
    downloadSection: (meta, options) =>
      ipcRenderer.invoke("onenote:download-section", meta, options),
    ackSections: (etags) => ipcRenderer.invoke("onenote:ack", etags),
    pushSection: (req) => ipcRenderer.invoke("onenote:push", req),
    createPage: (req) => ipcRenderer.invoke("onenote:create-page", req),
    deletePage: (req) => ipcRenderer.invoke("onenote:delete-page", req),
    open: (target) => ipcRenderer.invoke("onenote:open", target),
    onDeviceCode: (listener) => subscribe("onenote:device-code", listener),
  },
  ext: {
    invoke: (id, method, ...args) =>
      ipcRenderer.invoke(extensionChannel(id, method), ...args),
    on: (id, event, listener) => subscribe(extensionChannel(id, event), listener),
  },
  stopAgent: () => ipcRenderer.send("agent:stop"),
  agent: (request) => ipcRenderer.invoke("agent:run", request),
  index: (notes, vocabulary) =>
    ipcRenderer.invoke("agent:index", notes, vocabulary),
  onAgentEvent: (listener) => subscribe("agent:event", listener),
  onTool: (listener) => subscribe("agent:tool", listener),
  reply: (reply) => ipcRenderer.send("agent:reply", reply),
  setWindowButtonsVisible: (visible) =>
    ipcRenderer.send("window:buttons", visible),
  log: (entry) => ipcRenderer.send("log:write", entry),
  revealLogs: () => ipcRenderer.invoke("logs:reveal"),
};

// Handed out once: the app claims it at startup, before any interactive
// note's code runs, so that code can't reach Git, the agent or the files.
let claimed = false;
contextBridge.exposeInMainWorld("itonoxClaim", () => {
  if (claimed) return null;
  claimed = true;
  return bridge;
});
