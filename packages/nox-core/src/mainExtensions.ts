/**
 * The main-process half of a built-in extension. `activateMain` registers
 * IPC handlers with `ext.handle(method, fn)`; the renderer calls them with
 * `nox.ext.invoke(id, method, ...args)` over the `ext:<id>:<method>`
 * channel, and `ext.emit(event, payload)` reaches `nox.ext.on(id, event)`.
 *
 * Plain TypeScript (no Solid, no Electron import): the host (Electron's main
 * process, or the web server) bundles it and supplies the context.
 */
import type { createLibrary } from "@nox/library";
import type { HostClient } from "./hostClient";

export type { HostClient };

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
  /** A folder to start spawned command-line tools in. */
  workingDirectory: string;
  /** Whether this is the installed app rather than a development checkout. */
  packaged: boolean;
  /**
   * The desktop app's native window (an Electron `BrowserWindow`) of a client,
   * to parent a dialog or place a native view; null when it has closed.
   * Absent in hosts without windows. Only main halves that already depend
   * on Electron should cast and use it.
   */
  nativeWindow?: (client: HostClient) => unknown;
  /** The open notes library; replaced when the user picks another folder. */
  library: () => MainLibrary;
  /**
   * Handle `nox.ext.invoke(id, method, ...args)`. With `queued`, the call
   * waits its turn behind note writes (for work on the library's files).
   * With `client`, `fn` gets the calling `HostClient` before the arguments
   * (to tie a run to that window, or to find it with `nativeWindow`).
   */
  handle: (
    method: string,
    fn: (...args: never[]) => unknown,
    options?: { queued?: boolean; client?: boolean },
  ) => void;
  /** Send `payload` to the open clients, to `nox.ext.on(id, event)` listeners. */
  emit: (event: string, payload?: unknown) => void;
  /** Whether the user has the extension turned on (Settings › Extensions). */
  enabled: () => boolean;
  /**
   * Work to finish before the app quits (queued behind note writes). The app
   * waits a few seconds at most, so it must not be essential.
   */
  beforeQuit: (task: () => Promise<unknown>) => void;
  /**
   * Serve a self-contained HTML page at a private `nox://preview/...` URL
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
