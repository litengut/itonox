import { contextBridge, ipcRenderer } from "electron";
import type { ItonoxBridge } from "./bridge";

const bridge: ItonoxBridge = {
  load: () => ipcRenderer.invoke("notes:load"),
  save: (notes) => ipcRenderer.invoke("notes:save", notes),
  saveChanges: (changes) => ipcRenderer.invoke("notes:save-changes", changes),
  gitSettings: () => ipcRenderer.invoke("git:settings"),
  configureGit: (settings) => ipcRenderer.invoke("git:configure", settings),
  syncGit: () => ipcRenderer.invoke("git:sync"),
  publishDrawing: (path, png) => ipcRenderer.invoke("onenote:publish", path, png),
  stopAgent: () => ipcRenderer.send("agent:stop"),
  agent: (request) => ipcRenderer.invoke("agent:run", request),
  index: (notes) => ipcRenderer.invoke("agent:index", notes),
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
