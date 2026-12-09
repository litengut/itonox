import { contextBridge, ipcRenderer } from "electron";
import type { ItonoxBridge } from "./bridge";
import type { OneNoteSignInStatus } from "./onenote/types";

const appInfo: { branch?: string } = ipcRenderer.sendSync("app:info") ?? {};

const bridge: ItonoxBridge = {
  branch: typeof appInfo.branch === "string" ? appInfo.branch : undefined,
  load: () => ipcRenderer.invoke("notes:load"),
  save: (notes) => ipcRenderer.invoke("notes:save", notes),
  saveChanges: (changes) => ipcRenderer.invoke("notes:save-changes", changes),
  gitSettings: () => ipcRenderer.invoke("git:settings"),
  configureGit: (settings) => ipcRenderer.invoke("git:configure", settings),
  syncGit: () => ipcRenderer.invoke("git:sync"),
  publishDrawing: (path, png) => ipcRenderer.invoke("onenote:publish", path, png),
  oneNote: {
    getState: () => ipcRenderer.invoke("onenote:state"),
    saveConfig: (cfg) => ipcRenderer.invoke("onenote:save-config", cfg),
    signIn: (resource) => ipcRenderer.invoke("onenote:sign-in", resource),
    cancelSignIn: () => ipcRenderer.send("onenote:cancel-sign-in"),
    signOut: () => ipcRenderer.invoke("onenote:sign-out"),
    discoverNotebooks: () => ipcRenderer.invoke("onenote:discover"),
    selectNotebooks: (ids) => ipcRenderer.invoke("onenote:select", ids),
    listSyncSections: () => ipcRenderer.invoke("onenote:list-sections"),
    downloadSection: (meta) =>
      ipcRenderer.invoke("onenote:download-section", meta),
    ackSections: (etags) => ipcRenderer.invoke("onenote:ack", etags),
    pushSection: (req) => ipcRenderer.invoke("onenote:push", req),
    createPage: (req) => ipcRenderer.invoke("onenote:create-page", req),
    deletePage: (req) => ipcRenderer.invoke("onenote:delete-page", req),
    onDeviceCode: (listener) => {
      const receive = (
        _: Electron.IpcRendererEvent,
        status: OneNoteSignInStatus,
      ) => listener(status);
      ipcRenderer.on("onenote:device-code", receive);
      return () => {
        ipcRenderer.removeListener("onenote:device-code", receive);
      };
    },
  },
  stopAgent: () => ipcRenderer.send("agent:stop"),
  agent: (request) => ipcRenderer.invoke("agent:run", request),
  index: (notes, vocabulary) =>
    ipcRenderer.invoke("agent:index", notes, vocabulary),
  onAgentEvent: (listener) => {
    const receive = (
      _: Electron.IpcRendererEvent,
      event: Parameters<typeof listener>[0],
    ) => listener(event);
    ipcRenderer.on("agent:event", receive);
    return () => {
      ipcRenderer.removeListener("agent:event", receive);
    };
  },
  onTool: (listener) => {
    const receive = (
      _: Electron.IpcRendererEvent,
      call: Parameters<typeof listener>[0],
    ) => listener(call);
    ipcRenderer.on("agent:tool", receive);
    return () => {
      ipcRenderer.removeListener("agent:tool", receive);
    };
  },
  reply: (reply) => ipcRenderer.send("agent:reply", reply),
};

contextBridge.exposeInMainWorld("itonox", bridge);
