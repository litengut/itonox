/**
 * Entry point of the extension system. The engine lives in `./extensions/`
 * (points, host, services); this file re-exports it and keeps the
 * IPC bridge to an extension's main half.
 */
import { nox } from "./bridge";
import type { Disposer } from "./reactive/registry";

export * from "./extensions/points";
export * from "./extensions/contributions";
export * from "./extensions/services";
export * from "./extensions/extension";

type ApiMethods = Record<string, (...args: never[]) => Promise<unknown>>;

/**
 * Calls an extension's main-process handlers (`ext.handle` in its
 * `activateMain`) and listens to its events, over `ext:<id>:<name>` channels.
 */
export function extensionBridge<Api extends ApiMethods>(id: string) {
  return {
    invoke<K extends keyof Api & string>(
      method: K,
      ...args: Parameters<Api[K]>
    ): ReturnType<Api[K]> {
      return nox.ext.invoke(id, method, ...args) as ReturnType<Api[K]>;
    },
    on<T>(event: string, listener: (payload: T) => void): Disposer {
      return nox.ext.on(id, event, listener as (payload: unknown) => void);
    },
  };
}
