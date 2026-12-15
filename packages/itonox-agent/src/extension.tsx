/** @jsxImportSource @solidjs/web */
import { Asterisk, Sparkles } from "lucide";
import { defineExtension, points } from "@itonox/core/extensions";
import { activityPageId, claudePageId } from "./chat";
import { ActivityPage } from "./ui/ActivityPage";
import { ClaudePanel } from "./ui/ClaudePanel";
import { createAgentTools } from "./ui/agentTools";
import { agentProperties } from "./properties";
import "@itonox/canvas/augment";
import "./augment";

/**
 * The assistant: its tools are commands (`agent` set, hidden from the
 * palette), its pages (`claude`, `ai-activity`), and the service that builds
 * the context for commands the agent runs.
 */
export const agentExtension = defineExtension({
  id: "agent",
  name: "Assistant",
  locked: true,
  requires: ["canvas"],
  activate(ext) {
    const host = ext.services.agentHost;
    if (!host)
      throw new Error("Agent extension requires the agentHost service.");
    const { commands, turn } = createAgentTools({
      ...host,
      services: ext.services,
    });
    for (const command of commands) ext.contribute(points.commands, command);
    for (const property of agentProperties) ext.contribute(points.properties, property);
    ext.contribute(points.pages, {
      id: claudePageId,
      title: () => "Claude",
      icon: Asterisk,
      view: () => <ClaudePanel />,
      singleton: true,
    });
    ext.contribute(points.pages, {
      id: activityPageId,
      title: () => "AI activity",
      icon: Sparkles,
      view: () => <ActivityPage />,
      singleton: true,
    });
    ext.provide("agent", { turn });
  },
});
