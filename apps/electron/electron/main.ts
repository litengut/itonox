import { extensionChannel } from "@nox/core/mainExtensions";
import { app, BrowserWindow, ipcMain } from "electron";
import path from "node:path";
import { createHost } from "@nox/host";
import { builtinMainExtensions } from "./extensions";
import { desktopPlatform, isAppFrame, registerIpc } from "./ipc";
import { initLogging, registerLogIpc } from "./logger";
import { handleProtocols, registerSchemes } from "./protocol";
import { configureProfile, configureUserData } from "./profile";
import { appIcon, openWindow } from "./window";

// The order of the first steps matters, and ES imports are hoisted, so each
// piece is a function called from here instead of running when imported.

// Custom schemes must be registered before the app is ready.
registerSchemes();
app.setName("Nox");
// The user-data folder is chosen before logging: logs go under ~/Library/Logs/Nox,
// named after the app.
const userData = configureUserData();
initLogging();
registerLogIpc(isAppFrame);
// The library keeps the user-data folder as chosen above; the per-branch
// Chromium profile that `configureProfile` switches to is for the rest.
const { devOrigin, branch } = configureProfile();

const host = createHost({
  platform: desktopPlatform(userData),
  extensions: builtinMainExtensions,
});
registerIpc(host);

// macOS delivers open-url before the library is ready on a cold launch.
let pendingPage: string | undefined;
let pageWindow: BrowserWindow | undefined;
function showPendingPage() {
  if (!pendingPage || !pageWindow || pageWindow.isDestroyed()) return;
  if (pageWindow.isMinimized()) pageWindow.restore();
  pageWindow.show();
  pageWindow.focus();
  pageWindow.webContents.send(extensionChannel("onenote", "open-page"), pendingPage);
  pendingPage = undefined;
}
ipcMain.on("onenote-page-ready", (event) => {
  if (!isAppFrame(event.sender, event.senderFrame)) return;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  pageWindow = win;
  win.webContents.once("did-start-loading", () => {
    if (pageWindow === win) pageWindow = undefined;
  });
  showPendingPage();
});
app.on("open-url", (event, url) => {
  if (!url.startsWith("nox-onenote://open?") || url.length > 8192) return;
  event.preventDefault();
  pendingPage = url;
  if (app.isReady() && !BrowserWindow.getAllWindows().length) openWindow({ host, devOrigin, branch });
  showPendingPage();
});

app.whenReady().then(() => {
  if (process.platform === "darwin") app.dock?.setIcon(appIcon);
  handleProtocols(host, path.resolve(import.meta.dirname, "../renderer"));
  if (!BrowserWindow.getAllWindows().length) openWindow({ host, devOrigin, branch });
});
app.on("activate", () => {
  if (!BrowserWindow.getAllWindows().length) openWindow({ host, devOrigin, branch });
});

// Let extensions finish their work (Git commits the last edits). Bounded so a
// slow or broken extension never blocks quitting.
let quitTasksDone = false;
app.on("before-quit", (event) => {
  if (quitTasksDone) return;
  quitTasksDone = true;
  event.preventDefault();
  void host.shutdown().finally(() => app.quit());
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
