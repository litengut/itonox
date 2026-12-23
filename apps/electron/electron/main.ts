import { extensionChannel } from "@nox/core/mainExtensions";
import { findOneNoteDeepLink, isOneNoteDeepLink } from "@nox/ext-onenote/openPage";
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
// The library keeps the user-data folder as chosen above; the per-branch
// Chromium profile that `configureProfile` switches to is for the rest.
const { devOrigin, branch } = configureProfile();

// Acquire the single-instance lock after `configureProfile` so each dev branch
// profile locks independently while packaged builds forward deep links (Linux &
// Windows) to the running instance.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  registerLogIpc(isAppFrame);
  // Only register OS protocol handlers for packaged builds so running in dev
  // mode does not clobber an installed packaged Nox's protocol registration.
  if (app.isPackaged) {
    app.setAsDefaultProtocolClient("nox");
    app.setAsDefaultProtocolClient("nox-onenote");
  }

  const host = createHost({
    platform: desktopPlatform(userData),
    extensions: builtinMainExtensions,
  });
  registerIpc(host);

  // Cold-start deep links arrive via `process.argv` on Linux/Windows and via
  // `open-url` (often before ready) on macOS.
  let pendingPage: string | undefined = findOneNoteDeepLink(process.argv);
  let pageWindow: BrowserWindow | undefined;

  function focusWindow(win: BrowserWindow) {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  function showPendingPage() {
    if (!pendingPage || !pageWindow || pageWindow.isDestroyed()) return;
    focusWindow(pageWindow);
    pageWindow.webContents.send(extensionChannel("onenote", "open-page"), pendingPage);
    pendingPage = undefined;
  }

  function handleDeepLink(url: string) {
    if (!isOneNoteDeepLink(url)) return;
    pendingPage = url;
    if (app.isReady()) {
      const existing = BrowserWindow.getAllWindows()[0];
      if (!existing) openWindow({ host, devOrigin, branch });
      else if (!pageWindow && (existing.isVisible() || existing.isMinimized())) focusWindow(existing);
    }
    showPendingPage();
  }

  ipcMain.on("onenote-page-ready", (event) => {
    if (!isAppFrame(event.sender, event.senderFrame)) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    pageWindow = win;
    win.webContents.once("did-start-loading", () => {
      if (pageWindow === win) pageWindow = undefined;
    });
    win.once("closed", () => {
      if (pageWindow === win) pageWindow = undefined;
    });
    showPendingPage();
  });

  app.on("open-url", (event, url) => {
    if (!isOneNoteDeepLink(url)) return;
    event.preventDefault();
    handleDeepLink(url);
  });

  app.on("second-instance", (_event, commandLine) => {
    const url = findOneNoteDeepLink(commandLine);
    if (url) {
      handleDeepLink(url);
      return;
    }
    if (!app.isReady()) return;
    const existing = BrowserWindow.getAllWindows()[0];
    if (existing) {
      if (existing.isVisible() || existing.isMinimized()) focusWindow(existing);
    } else {
      openWindow({ host, devOrigin, branch });
    }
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
}
