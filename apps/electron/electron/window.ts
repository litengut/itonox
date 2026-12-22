import { BrowserWindow, shell } from "electron";
import path from "node:path";
import type { Host } from "@nox/host";
import { clientFor } from "./hostClient";
import { legacyStorageMoved } from "./legacyStorage";
import { logger } from "./logger";
import { loadWindowState, trackWindowState } from "./windowState";

export const appIcon = path.resolve(import.meta.dirname, "../../assets/icon.png");

export type WindowOptions = {
  host: Host;
  /** The Vite dev server's address, when running against one. */
  devOrigin: string | undefined;
  /** The checkout's git branch, shown in the title. */
  branch: string | undefined;
};

/** Opens an app window and connects it to the host. */
export function openWindow({ host, devOrigin, branch }: WindowOptions) {
  const minimum = { width: 850, height: 560 };
  const saved = loadWindowState(minimum);
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    ...saved?.bounds,
    minWidth: minimum.width,
    minHeight: minimum.height,
    backgroundColor: "#080808",
    // Shown on first paint, so launch opens on the space's gradient (painted
    // by public/boot.js) rather than a flash of the solid background.
    show: false,
    icon: appIcon,
    title: branch ? `Nox (${branch})` : "Nox",
    ...(process.platform === "darwin" && { titleBarStyle: "hidden" }),
    webPreferences: {
      preload: path.join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // No macOS traffic lights: the menu and its shortcuts cover close, minimize
  // and zoom.
  if (process.platform === "darwin") window.setWindowButtonVisibility(false);
  // The window receives the extensions' events until it closes.
  host.attach(clientFor(window.webContents));
  let shown = false;
  const reveal = () => {
    if (shown || window.isDestroyed()) return;
    shown = true;
    // maximize() also shows the window.
    if (saved?.maximized && !saved.fullScreen) window.maximize();
    else window.show();
    if (saved?.fullScreen) window.setFullScreen(true);
  };
  window.once("ready-to-show", reveal);
  setTimeout(reveal, 3000);
  trackWindowState(window);
  window.webContents.on("before-input-event", (_, input) => {
    const primary = process.platform === "darwin" ? input.meta : input.control;
    window.webContents.setIgnoreMenuShortcuts(
      primary &&
        !input.alt &&
        ((!input.shift && input.code === "KeyW") ||
          (input.shift && (input.code === "KeyR" || input.code === "KeyE"))),
    );
  });
  // Block navigation away from the app, but let Vite's dev client reload the
  // page (a reload of the same URL arrives here as a navigation too).
  window.webContents.on("will-navigate", (event) => {
    if (devOrigin && new URL(event.url).origin === new URL(devOrigin).origin)
      return;
    event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("preload-error", (_, file, error) =>
    logger.error("Preload failed:", file, error),
  );
  // Renderer errors reach the log through src/app/log.ts; in development,
  // also echo Vite's messages to the terminal.
  if (devOrigin) {
    window.webContents.on("console-message", ({ message }) => {
      if (message.startsWith("[vite]")) logger.debug(message);
    });
  }
  window.webContents.on("did-fail-load", (_, code, description, url) =>
    logger.error(`Window failed to load ${url}: ${description} (${code})`),
  );
  window.webContents.on("did-finish-load", () =>
    logger.info("Nox desktop window loaded."),
  );
  const startUrl = devOrigin ?? "nox://app/index.html";
  void (devOrigin ? window.webContents.session.clearCache() : legacyStorageMoved())
    .then(() => window.loadURL(startUrl))
    .catch(console.error);
  return window;
}
