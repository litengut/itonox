/**
 * The main-process half of a built-in extension. `activateMain` registers
 * IPC handlers with `ext.handle(method, fn)`; the renderer calls them with
 * `itonox.ext.invoke(id, method, ...args)` over the `ext:<id>:<method>`
 * channel, and `ext.emit(event, payload)` reaches `itonox.ext.on(id, event)`.
 *
 * Plain TypeScript (no Solid, no Electron import): the Electron main build
 * bundles it, and the app's main process supplies the context.
 */
import type { createLibrary } from "@itonox/library";

export type MainLibrary = ReturnType<typeof createLibrary>;

export type MainLogger = {
  info: (message: string, ...details: unknown[]) => void;
  warn: (message: string, ...details: unknown[]) => void;
  error: (message: string, ...details: unknown[]) => void;
};

export type MainExtensionContext = {
  id: string;
  /** The app's data folder (settings files, tokens). */
  userData: string;
  /** The open notes library; replaced when the user picks another folder. */
  library: () => MainLibrary;
  /**
   * Handle `itonox.ext.invoke(id, method, ...args)`. With `queued`, the call
   * waits its turn behind note writes (for work on the library's files).
   * With `sender`, `fn` gets the calling window's Electron `WebContents`
   * before the arguments (e.g. to parent a dialog to that window).
   */
  handle: (
    method: string,
    fn: (...args: never[]) => unknown,
    options?: { queued?: boolean; sender?: boolean },
  ) => void;
  /** Send `payload` to the app's windows, to `itonox.ext.on(id, event)` listeners. */
  emit: (event: string, payload?: unknown) => void;
  /** Whether the user has the extension turned on (Settings › Extensions). */
  enabled: () => boolean;
  /**
   * Work to finish before the app quits (queued behind note writes). The app
   * waits a few seconds at most, so it must not be essential.
   */
  beforeQuit: (task: () => Promise<unknown>) => void;
  /**
   * Serve a self-contained HTML page at a private `itonox://preview/...` URL
   * for an iframe in the app (the app's own CSP would block its inline
   * scripts in `srcdoc`). Only the latest few pages stay available.
   */
  servePreview: (html: string) => string;
  log: MainLogger;
};

export type MainExtension = {
  id: string;
  activateMain: (ext: MainExtensionContext) => void;
};

export function defineMainExtension(extension: MainExtension): MainExtension {
  return extension;
}

/** Extension ids, method and event names: lowercase words joined by dashes. */
export const extensionNamePattern = /^[a-z][a-z0-9-]{0,63}$/;

/** The IPC channel of an extension's method or event. */
export function extensionChannel(id: string, name: string) {
  if (!extensionNamePattern.test(id) || !extensionNamePattern.test(name))
    throw new Error(`Invalid extension channel: ${id}:${name}`);
  return `ext:${id}:${name}`;
}
