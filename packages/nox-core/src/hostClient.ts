/**
 * The connection a host talks to: one Electron window, or one browser
 * session. Hosts and the packages they run (`@nox/ai`, `@nox/agent`, the
 * built-in extensions) see only this, never a `WebContents` or a socket.
 *
 * Plain TypeScript, no Electron import.
 */
export type HostClient = {
  /** Stable for the life of the connection; unique among open clients. */
  id: string;
  /** Delivers an event to the client. Does nothing once the client is closed. */
  send(channel: string, payload: unknown): void;
  /** Whether the window has closed or the session ended for good. */
  isClosed(): boolean;
  /**
   * Calls `listener` once when the client closes (immediately, asynchronously,
   * if it already has). Returns a function that removes the listener.
   */
  onClose(listener: () => void): () => void;
};
