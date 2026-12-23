import { extensionChannel } from "@nox/core/mainExtensions";
import {
  browserUrl,
  findOneNoteDeepLink,
  isOneNoteDeepLink,
  parseOneNoteDeepLink,
} from "@nox/ext-onenote/openPage";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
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
  /** The window opened last. `getAllWindows` also has the hidden one that moves old storage. */
  let appWindow: BrowserWindow | undefined;

  function openAppWindow() {
    appWindow = openWindow({ host, devOrigin, branch });
  }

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

  /** With OneNote sync turned off no page listens for the link: offer the browser instead. */
  async function offerBrowserWhenOff() {
    if (!pendingPage || host.extensions.enabled("onenote")) return;
    const parsed = parseOneNoteDeepLink(pendingPage);
    pendingPage = undefined;
    const web = parsed && browserUrl(parsed);
    const win = appWindow;
    if (!win || win.isDestroyed()) return;
    // A new window stays hidden until its first paint, at most 3 seconds, and
    // would then cover a dialog that is already open.
    if (!win.isVisible() && !win.isMinimized()) {
      await new Promise<void>((resolve) => {
        win.once("show", () => resolve());
        setTimeout(resolve, 4000);
      });
      if (win.isDestroyed()) return;
    }
    const { response } = await dialog.showMessageBox(win, {
      type: "info",
      message: "OneNote sync is turned off in Nox",
      detail: web
        ? `Turn it on in Settings to open OneNote links here, or open this one on ${new URL(web).host}.`
        : "Turn it on in Settings to open OneNote links here.",
      buttons: web ? ["Open in browser", "Cancel"] : ["OK"],
      defaultId: 0,
      cancelId: web ? 1 : 0,
    });
    if (web && response === 0) await shell.openExternal(web);
  }

  function handleDeepLink(url: string) {
    if (!isOneNoteDeepLink(url)) return;
    pendingPage = url;
    if (app.isReady()) {
      const existing = BrowserWindow.getAllWindows()[0];
      if (!existing) openAppWindow();
      else if (!pageWindow && (existing.isVisible() || existing.isMinimized())) focusWindow(existing);
      void offerBrowserWhenOff().catch(console.error);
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
      openAppWindow();
    }
  });

  app.whenReady().then(() => {
    if (process.platform === "darwin") app.dock?.setIcon(appIcon);
    handleProtocols(host, path.resolve(import.meta.dirname, "../renderer"));
    if (!BrowserWindow.getAllWindows().length) openAppWindow();
    void offerBrowserWhenOff().catch(console.error);
  });

  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) openAppWindow();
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
