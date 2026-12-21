import type { AgentTurn } from "@nox/core/commands/types";
import type { AppStore } from "@nox/core/register";
import type { AgentHost } from "./ui/agentTools";

/** What the agent extension offers other code. */
export type AgentService = {
  /** The context for commands run on behalf of the chat `chatId`. */
  turn: (chatId: string) => AgentTurn;
};

/** Store-owned host callbacks and store access provided to the agent extension. */
export type AgentHostService = AgentHost & {
  app: AppStore;
};

declare module "@nox/core/extensions/services" {
  interface Services {
    agent: AgentService;
    agentHost: AgentHostService;
  }
  interface ServiceOwners {
    agent: "agent";
  }
}
