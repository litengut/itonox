import type { HostClient } from "@nox/core/hostClient";

export type FakeClient = HostClient & {
  sent: { channel: string; payload: unknown }[];
  /** Closes the client, like its window closing. */
  close(): void;
};

export function fakeClient(id: string): FakeClient {
  const listeners = new Set<() => void>();
  let closed = false;
  return {
    id,
    sent: [],
    send(channel, payload) {
      if (!closed) this.sent.push({ channel, payload });
    },
    isClosed: () => closed,
    onClose(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      closed = true;
      for (const listener of [...listeners]) listener();
      listeners.clear();
    },
  };
}
