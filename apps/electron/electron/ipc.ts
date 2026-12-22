import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import path from "node:path";
import { channels, type ChannelName } from "@nox/host/channels";
import type { Host, HostPlatform } from "@nox/host";
import { clientFor, contentsOf, windowOf } from "./hostClient";
import { logger } from "./logger";
import { trafficLightPosition } from "./window";


/** What the host asks of the desktop app: dialogs, the window, the shell. */
export function desktopPlatform(userData: string): HostPlatform {
  return {
    userData,
    // The per-branch Chromium profile: `app.getPath("userData")` after
    // `configureProfile`. The semantic index and spawned CLIs live there.
    profileDir: app.getPath("userData"),
    packaged: app.isPackaged,
    defaultLibraryFolder: path.join(app.getPath("documents"), "Nox"),
    logger,
    previewUrl: (token) => `nox://preview/${token}/`,
    nativeWindow: windowOf,
    async chooseFolder(client, options) {
      const window = windowOf(client);
      const dialogOptions: Electron.OpenDialogOptions = {
        ...options,
        properties: ["openDirectory", "createDirectory"],
      };
      const picked = window
        ? await dialog.showOpenDialog(window, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);
      const target = picked.filePaths[0];
      return picked.canceled ? undefined : target;
    },
    openPath: (target) => shell.openPath(target),
    async capture(client, { x, y, width, height }) {
      const contents = contentsOf(client);
      if (!contents) throw new Error("The window has closed.");
      const image = await contents.capturePage({
        x: Math.max(0, Math.round(x)),
        y: Math.max(0, Math.round(y)),
        width: Math.round(width),
        height: Math.round(height),
      });
      return image.toPNG().toString("base64");
    },
    setWindowButtonsVisible(client, visible) {
      if (process.platform !== "darwin") return;
      const window = windowOf(client);
      if (!window) return;
      window.setWindowButtonVisibility(visible);
      // Showing the buttons again resets them to the default macOS position, so
      // put them back where the sidebar's title bar expects them.
      if (visible) window.setWindowButtonPosition(trafficLightPosition);
    },
  };
}

/**
 * Connects the host to Electron's IPC: each request channel in the shared
 * table, and each channel the extensions registered, answers through
 * `host`, with the calling window as its client.
 */
export function registerIpc(host: Host) {
  for (const name of Object.keys(channels) as ChannelName[]) {
    const { kind, handler } = channels[name];
    if (handler !== "host") continue;
    if (kind === "invoke")
      ipcMain.handle(name, (event, ...args: unknown[]) =>
        host.invoke(clientFor(event.sender), name, args),
      );
    else if (kind === "send")
      ipcMain.on(name, (event, ...args: unknown[]) => {
        try {
          host.send(clientFor(event.sender), name, args);
        } catch (error) {
          logger.warn(`Ignored an invalid ${name} message:`, error);
        }
      });
    else if (kind === "sync")
      ipcMain.on(name, (event, ...args: unknown[]) => {
        try {
          event.returnValue = host.sync(clientFor(event.sender), name, args);
        } catch (error) {
          logger.warn(`Could not answer ${name}:`, error);
          // The renderer blocks until it gets a value.
          event.returnValue = null;
        }
      });
  }
  for (const channel of host.extensions.channels())
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      if (event.senderFrame !== event.sender.mainFrame)
        throw Error("Invalid extension caller");
      return host.extensions.invoke(clientFor(event.sender), channel, args);
    });
}

/** Whether `frame` is the top frame of one of the app's windows. */
export const isAppFrame = (
  sender: Electron.WebContents,
  frame: Electron.WebFrameMain | null,
) =>
  !!frame &&
  frame === sender.mainFrame &&
  BrowserWindow.fromWebContents(sender) !== null;
