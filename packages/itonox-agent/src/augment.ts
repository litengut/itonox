import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Note } from "@itonox/core/notes";
import type { PropertyValue } from "@itonox/core/properties";
import type { AppStore } from "@itonox/core/register";
import type { AgentHost } from "./ui/agentTools";

/** What a command run by the agent can use: the running chat and its helpers. */
export type AgentTurn = {
  chatId: string;
  /** Runs `task` once the agent's reply has finished (e.g. work that pauses editing). */
  afterTurn: (task: () => void) => void;
  /** The note with this ID, else the open note; throws when there is none. Marks it as used by the chat. */
  note: (id?: string) => Note;
  /** Marks a note the command created or changed as used by the chat. */
  touch: (noteId: string) => void;
  /** Opens a canvas if needed and resolves with its live API. */
  canvas: (noteId: string) => Promise<ExcalidrawImperativeAPI>;
  /** Applies property values (by property ID or key) to a note, as create_note does. */
  withProperties: (note: Note, values?: Record<string, PropertyValue>) => Note;
};

/** What the agent extension offers other code. */
export type AgentService = {
  /** The context for commands run on behalf of the chat `chatId`. */
  turn: (chatId: string) => AgentTurn;
};

/** Store-owned host callbacks and store access provided to the agent extension. */
export type AgentHostService = AgentHost & {
  app: AppStore;
};

declare module "@itonox/core/commands/types" {
  interface CommandSources {
    agent: AgentTurn;
  }
}

declare module "@itonox/core/extensions/services" {
  interface Services {
    agent: AgentService;
    agentHost: AgentHostService;
  }
  interface ServiceOwners {
    agent: "agent";
  }
}
