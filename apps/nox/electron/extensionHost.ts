import { BrowserWindow, ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import {
  extensionChannel,
  type MainExtension,
  type MainExtensionContext,
  type MainLibrary,
  type MainLogger,
} from "@itonox/core/mainExtensions";

type Host = {
  userData: string;
  library: () => MainLibrary;
  /** The library write queue. */
  queue: <T>(operation: () => Promise<T>) => Promise<T>;
  logger: { scope: (name: string) => MainLogger };
};

/** Whether the user turned an extension on, from the `extensions` preference. */
function enabledIn(library: MainLibrary, extension: MainExtension) {
  let saved: unknown;
  try {
    saved = library.loadPreferencesSync()?.extensions;
  } catch {}
  const value =
    saved && typeof saved === "object" ? (saved as Record<string, unknown>)[extension.id] : undefined;
  return typeof value === "boolean" ? value : true;
}

/** HTML served at itonox://preview/<token>/, newest last. */
export const previews = new Map<string, string>();
const previewLimit = 8;

const quitLimitMs = 5000;
const quitTasks: (() => Promise<unknown>)[] = [];

/** Runs the extensions' before-quit work through the write queue, bounded to 5 seconds. */
export function runBeforeQuit(queue: Host["queue"]) {
  const all = Promise.all(quitTasks.map((task) => queue(task).catch(() => {})));
  const limit = new Promise((resolve) => setTimeout(resolve, quitLimitMs));
  return Promise.race([all, limit]);
}

/**
 * Runs every built-in extension's `activateMain`. Their handlers are passive
 * (they answer calls), so they register whether or not the user enabled the
 * extension; a disabled extension's renderer half simply never calls them.
 */
export function activateMainExtensions(extensions: readonly MainExtension[], host: Host) {
  for (const extension of extensions) {
    const log = host.logger.scope(extension.id);
    const ext: MainExtensionContext = {
      id: extension.id,
      userData: host.userData,
      library: host.library,
      handle(method, fn, options) {
        const call = fn as (...args: unknown[]) => unknown;
        ipcMain.handle(extensionChannel(extension.id, method), (event, ...args: unknown[]) => {
          if (event.senderFrame !== event.sender.mainFrame) throw Error("Invalid extension caller");
          if (options?.sender) args.unshift(event.sender);
          return options?.queued ? host.queue(async () => call(...args)) : call(...args);
        });
      },
      emit(event, payload) {
        const channel = extensionChannel(extension.id, event);
        for (const window of BrowserWindow.getAllWindows())
          if (!window.isDestroyed()) window.webContents.send(channel, payload);
      },
      log,
      enabled: () => enabledIn(host.library(), extension),
      beforeQuit(task) {
        quitTasks.push(task);
      },
      servePreview(html) {
        const token = randomUUID();
        previews.set(token, html);
        for (const old of previews.keys()) {
          if (previews.size <= previewLimit) break;
          previews.delete(old);
        }
        return "itonox://preview/" + token + "/";
      },
    };
    try {
      extension.activateMain(ext);
    } catch (error) {
      log.error(`activateMain failed`, error);
    }
  }
}
