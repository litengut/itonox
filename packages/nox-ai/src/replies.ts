import type { HostClient } from "@nox/core/hostClient";
import type { ToolReply } from "./types";

/**
 * Routes the replies a client sends to the tool calls of its agent run.
 * A reply reaches only the listeners of the client that sent it, so a window
 * can never answer another window's run.
 */
export type ToolReplies = {
  /** Calls `listener` for each reply `client` sends. Returns an unsubscribe. */
  subscribe(client: HostClient, listener: (reply: ToolReply) => void): () => void;
  /** Hands over a reply that `client` sent. Malformed replies are dropped. */
  deliver(client: HostClient, reply: unknown): void;
};

export function createToolReplies(): ToolReplies {
  const listeners = new Map<string, Set<(reply: ToolReply) => void>>();
  return {
    subscribe(client, listener) {
      let set = listeners.get(client.id);
      if (!set) listeners.set(client.id, (set = new Set()));
      set.add(listener);
      return () => {
        set.delete(listener);
        if (!set.size && listeners.get(client.id) === set)
          listeners.delete(client.id);
      };
    },
    deliver(client, reply) {
      if (!reply || typeof reply !== "object") return;
      const { id, result, error } = reply as Record<string, unknown>;
      if (typeof id !== "string") return;
      const value: ToolReply = {
        id,
        result,
        error: typeof error === "string" ? error : undefined,
      };
      for (const listener of [...(listeners.get(client.id) ?? [])])
        listener(value);
    },
  };
}
