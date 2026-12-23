import { randomUUID } from "node:crypto";
import {
  extensionChannel,
  type MainExtension,
  type MainExtensionContext,
  type MainLibrary,
  type MainLogger,
} from "@nox/core/mainExtensions";
import type { HostClient } from "@nox/core/hostClient";
import type { WriteQueue } from "./queue";

type ExtensionHandler = (client: HostClient, args: unknown[]) => unknown;

export type ExtensionServices = {
  userData: string;
  workingDirectory: string;
  packaged: boolean;
  library: () => MainLibrary;
  queue: WriteQueue;
  logger: { scope: (name: string) => MainLogger };
  /** The open clients, for events. */
  clients: () => Iterable<HostClient>;
  /** The address a preview page is served at. */
  previewUrl: (token: string) => string;
  nativeWindow?: (client: HostClient) => unknown;
};

/** Whether the user turned an extension on, from the `extensions` preference. */
function enabledIn(library: MainLibrary, extension: MainExtension) {
  let saved: unknown;
  try {
    saved = library.loadPreferencesSync()?.extensions;
  } catch {}
  const value =
    saved && typeof saved === "object"
      ? (saved as Record<string, unknown>)[extension.id]
      : undefined;
  return typeof value === "boolean" ? value : true;
}

const previewLimit = 8;
const quitLimitMs = 5000;

/**
 * Activates the extensions' main halves and keeps what they register: their
 * handlers, their preview pages, and their before-quit tasks.
 */
export function createExtensionHost(
  extensions: readonly MainExtension[],
  services: ExtensionServices,
) {
  const handlers = new Map<string, ExtensionHandler>();
  /** HTML served as a preview page by token, newest last. */
  const previews = new Map<string, string>();
  const quitTasks: (() => Promise<unknown>)[] = [];

  /**
   * Activates every extension. Their handlers are passive (they answer
   * calls), so they register whether or not the user enabled the extension;
   * a disabled extension's UI half simply never calls them.
   */
  for (const extension of extensions) {
    const log = services.logger.scope(extension.id);
    const ext: MainExtensionContext = {
      id: extension.id,
      userData: services.userData,
      workingDirectory: services.workingDirectory,
      packaged: services.packaged,
      nativeWindow: services.nativeWindow,
      library: services.library,
      handle(method, fn, options) {
        const channel = extensionChannel(extension.id, method);
        if (handlers.has(channel))
          throw new Error(`Extension channel ${channel} is already handled.`);
        const call = fn as (...args: unknown[]) => unknown;
        handlers.set(channel, (client, args) => {
          if (options?.client) args = [client, ...args];
          return options?.queued
            ? services.queue(async () => call(...args))
            : call(...args);
        });
      },
      emit(event, payload) {
        const channel = extensionChannel(extension.id, event);
        for (const client of services.clients())
          if (!client.isClosed()) client.send(channel, payload);
      },
      log,
      enabled: () => enabledIn(services.library(), extension),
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
        return services.previewUrl(token);
      },
    };
    try {
      extension.activateMain(ext);
    } catch (error) {
      log.error(`activateMain failed`, error);
    }
  }

  return {
    /** Whether the user has the extension `id` turned on. */
    enabled(id: string) {
      const extension = extensions.find((item) => item.id === id);
      return !!extension && enabledIn(services.library(), extension);
    },
    /** Every `ext:<id>:<method>` channel the extensions handle. */
    channels: () => [...handlers.keys()],
    /** Answers a call to an extension channel. */
    invoke(client: HostClient, channel: string, args: unknown[]) {
      const handler = handlers.get(channel);
      if (!handler) return Promise.reject(new Error(`Unknown channel: ${channel}`));
      try {
        return Promise.resolve(handler(client, [...args]));
      } catch (error) {
        return Promise.reject(error);
      }
    },
    /** The HTML of the preview page `token`, if it is still kept. */
    preview: (token: string) => previews.get(token),
    /** Runs the extensions' before-quit work through the write queue, bounded to 5 seconds. */
    runBeforeQuit() {
      const all = Promise.all(
        quitTasks.map((task) => services.queue(task).catch(() => {})),
      );
      const limit = new Promise((resolve) => setTimeout(resolve, quitLimitMs));
      return Promise.race([all, limit]);
    },
  };
}

export type ExtensionHost = ReturnType<typeof createExtensionHost>;
