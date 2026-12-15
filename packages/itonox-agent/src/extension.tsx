import { defineExtension, points } from "@itonox/core/extensions";
import { createAgentTools } from "./ui/agentTools";
import { agentProperties } from "./properties";
import "./augment";

/**
 * The assistant: its tools are commands (`agent` set, hidden from the
 * palette), and the service that builds the context for commands the agent runs.
 */
export const agentExtension = defineExtension({
  id: "agent",
  name: "Assistant",
  locked: true,
  activate(ext) {
    const store = ext.app.store;
    const { commands, turn } = createAgentTools({
      ...store.agentHost,
      app: store,
      extensionApp: ext.app,
    });
    for (const command of commands) ext.contribute(points.commands, command);
    for (const property of agentProperties) ext.contribute(points.properties, property);
    ext.provide("agent", { turn });
  },
});
