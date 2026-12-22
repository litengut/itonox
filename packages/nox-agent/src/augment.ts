import type { AgentTurn } from "@nox/core/commands/types";
import type { Chat } from "./chatState";

/** What the agent extension offers other code. */
export type AgentService = {
  /** The context for commands run on behalf of the chat `chatId`. */
  turn: (chatId: string) => AgentTurn;
};

declare module "@nox/core/extensions/services" {
  /**
   * Claude's chat, its docked/full screen panel and its saved history: the
   * chat factory's surface (`createChat`) without its internals, on top of the
   * part `@nox/core` declares for packages below the agent.
   */
  interface ChatService
    extends Omit<
      Chat,
      | "claudeDocked"
      | "setClaudeDocked"
      | "setDrafts"
      | "claudeTabTitle"
      | "running"
      | "describeContext"
      | "runningChat"
      | "setShowClaude"
      | "prompt"
      | "subscribe"
    > {}
  interface Services {
    agent: AgentService;
  }
  interface ServiceOwners {
    agent: "agent";
  }
}
