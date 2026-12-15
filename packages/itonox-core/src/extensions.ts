/**
 * Entry point of the extension system. The engine lives in `./extensions/`
 * (points, host, services); this file re-exports it and keeps the
 * IPC bridge to an extension's main half and the small reactive registry.
 */
import { createSignal, type Accessor } from "solid-js";
import { itonox } from "./bridge";

export * from "./extensions/points";
export * from "./extensions/contributions";
export * from "./extensions/services";
export * from "./extensions/extension";
export * from "./extensions/app";

export type Disposer = () => void;

// -------------------------------------------------------------- IPC bridge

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
      return itonox.ext.invoke(id, method, ...args) as ReturnType<Api[K]>;
    },
    on<T>(event: string, listener: (payload: T) => void): Disposer {
      return itonox.ext.on(id, event, listener as (payload: unknown) => void);
    },
  };
}

// ------------------------------------------------------------------ registry

/** A reactive list that `register` adds to and whose disposer removes the entry again. */
export function createRegistry<T>() {
  // App setup and teardown register and dispose entries inside Solid owners.
  const [items, setItems] = createSignal<readonly T[]>([], { ownedWrite: true });
  function register(item: T): Disposer {
    // Wrap so registering the same value twice yields two removable entries.
    const entry = { item };
    entries.push(entry);
    setItems(() => entries.map((e) => e.item));
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const index = entries.indexOf(entry);
      if (index >= 0) entries.splice(index, 1);
      setItems(() => entries.map((e) => e.item));
    };
  }
  const entries: { item: T }[] = [];
  return { items: items as Accessor<readonly T[]>, register };
}
