import { BrowserWindow, webContents, type WebContents } from "electron";
import type { HostClient } from "@nox/host";

const clients = new Map<number, HostClient>();

/** The `HostClient` of a window's web contents (one per window, made on first use). */
export function clientFor(contents: WebContents): HostClient {
  const existing = clients.get(contents.id);
  if (existing) return existing;
  const id = contents.id;
  const client: HostClient = {
    id: String(id),
    send(channel, payload) {
      if (!contents.isDestroyed()) contents.send(channel, payload);
    },
    isClosed: () => contents.isDestroyed(),
    onClose(listener) {
      if (contents.isDestroyed()) {
        queueMicrotask(listener);
        return () => {};
      }
      contents.once("destroyed", listener);
      return () => {
        contents.removeListener("destroyed", listener);
      };
    },
  };
  clients.set(id, client);
  contents.once("destroyed", () => clients.delete(id));
  return client;
}

/** The web contents behind a client, or undefined once it has closed. */
export function contentsOf(client: HostClient) {
  const contents = webContents.fromId(Number(client.id));
  return contents && !contents.isDestroyed() ? contents : undefined;
}

/** The BrowserWindow of a client, for dialogs and native views; null once closed. */
export function windowOf(client: HostClient) {
  const contents = contentsOf(client);
  return contents ? BrowserWindow.fromWebContents(contents) : null;
}
