import { contextBridge, ipcRenderer } from "electron";
import { extensionChannel } from "@nox/core/mainExtensions";
import type {
  ChannelArgs,
  ChannelResult,
  EventChannel,
  EventPayload,
  InvokeChannel,
  SendChannel,
  SyncChannel,
} from "@nox/host/channels";
import type { NoxBoot, NoxBridge } from "@nox/app/bridge";

/** Request-and-reply call on a channel from the host's shared channel table. */
function invoke<C extends InvokeChannel>(
  channel: C,
  ...args: ChannelArgs<C>
): Promise<ChannelResult<C>> {
  return ipcRenderer.invoke(channel, ...args) as Promise<ChannelResult<C>>;
}
function send<C extends SendChannel>(channel: C, ...args: ChannelArgs<C>) {
  ipcRenderer.send(channel, ...args);
}
function listen<T>(channel: string, listener: (payload: T) => void) {
  const receive = (_: Electron.IpcRendererEvent, payload: T) =>
    listener(payload);
  ipcRenderer.on(channel, receive);
  return () => {
    ipcRenderer.removeListener(channel, receive);
  };
}
function subscribe<C extends EventChannel>(
  channel: C,
  listener: (payload: EventPayload<C>) => void,
) {
  return listen(channel, listener);
}

const bridge: NoxBridge = {
  load: () => invoke("notes:load"),
  migrateNotes: () => invoke("notes:migrate"),
  save: (notes) => invoke("notes:save", notes),
  saveChanges: (changes) => invoke("notes:save-changes", changes),
  loadSpaces: () => invoke("spaces:load"),
  saveSpaces: (spaces) => invoke("spaces:save", spaces),
  migrateProperties: (migration) => invoke("properties:migrate", migration),
  loadPropertyConfig: () => invoke("properties:load"),
  savePropertyConfig: (config) => invoke("properties:save", config),
  loadPreferencesSync: () =>
    ipcRenderer.sendSync("preferences:load-sync" satisfies SyncChannel),
  savePreferences: (prefs) => invoke("preferences:save", prefs),
  libraryFolder: () => invoke("library:location"),
  chooseLibraryFolder: () => invoke("library:choose"),
  revealLibraryFolder: () => invoke("library:reveal"),
  interactive: {
    compile: (request) => invoke("interactive:compile", request),
    writeAsset: (noteId, name, data) =>
      invoke("interactive:write-asset", noteId, name, data),
    removeAsset: (noteId, name) =>
      invoke("interactive:remove-asset", noteId, name),
    docs: (topic, query) => invoke("interactive:docs", topic, query),
    capture: (rect) => invoke("interactive:capture", rect),
  },

  ext: {
    invoke: (id, method, ...args) =>
      ipcRenderer.invoke(extensionChannel(id, method), ...args),
    on: (id, event, listener) => {
      const off = listen(extensionChannel(id, event), listener);
      if (id === "onenote" && event === "open-page") ipcRenderer.send("onenote-page-ready");
      return off;
    },
  },
  stopAgent: () => send("agent:stop"),
  agent: (request) => invoke("agent:run", request),
  index: (notes, vocabulary, model) =>
    invoke("agent:index", notes, vocabulary, model),
  onAgentEvent: (listener) => subscribe("agent:event", listener),
  onTool: (listener) => subscribe("agent:tool", listener),
  reply: (reply) => send("agent:reply", reply),
  setWindowButtonsVisible: (visible) => send("window:buttons", visible),
  semantic: {
    status: () => invoke("semantic:status"),
    plan: (entries) => invoke("semantic:plan", entries),
    embed: (items) => invoke("semantic:embed", items),
    search: (query, options) => invoke("semantic:search", query, options),
    pull: () => invoke("semantic:pull"),
    onPullProgress: (listener) => subscribe("semantic:pull-progress", listener),
    clear: () => invoke("semantic:clear"),
  },
  log: (entry) => send("log:write", entry),
  revealLogs: () => invoke("logs:reveal"),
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
