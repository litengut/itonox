/**
 * The main-process half of an extension. `activateMain` registers IPC
 * handlers with `ext.handle(method, fn)`; the renderer calls them with
 * `itonox.ext.invoke(id, method, ...args)` over the `ext:<id>:<method>`
 * channel, and `ext.emit(event, payload)` reaches `itonox.ext.on(id, event)`.
 *
 * Plain TypeScript (no Solid, no Electron import).
 */
import type { LibraryAdapter } from "../storage/contract";

export type MainLogger = {
  info: (message: string, ...details: unknown[]) => void;
  warn: (message: string, ...details: unknown[]) => void;
  error: (message: string, ...details: unknown[]) => void;
};

export type MainExtensionContextV2 = {
  id: string;
  /** The app's data folder (settings files, tokens). */
  userData: string;
  /** The open notes library; replaced when the user picks another folder. */
  library: () => LibraryAdapter;
  /**
   * Handle `itonox.ext.invoke(id, method, ...args)`. With `queued`, the call
   * waits its turn behind note writes. With `sender`, `fn` gets the calling
   * window's Electron `WebContents` before the arguments.
   */
  handle: (
    method: string,
    fn: (...args: never[]) => unknown,
    options?: { queued?: boolean; sender?: boolean },
  ) => void;
  /** Send `payload` to the app's windows, to `itonox.ext.on(id, event)` listeners. */
  emit: (event: string, payload?: unknown) => void;
  /** Whether the user has the extension turned on. */
  enabled: () => boolean;
  /** Work to finish before the app quits (queued behind note writes). */
  beforeQuit: (task: () => Promise<unknown>) => void;
  log: MainLogger;
};

export type MainExtensionV2 = {
  id: string;
  activateMain: (ext: MainExtensionContextV2) => void;
};

export function defineMainExtensionV2(extension: MainExtensionV2): MainExtensionV2 {
  return extension;
}
