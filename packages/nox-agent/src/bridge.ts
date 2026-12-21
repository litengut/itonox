import { z } from "zod";
import { agentTools, type AgentTool, type CommandService } from "@nox/core/commands";
import type { AgentToolSpec } from "./types";
import type { AgentTurn } from "@nox/core/commands/types";

const noArgs = z.object({});

/** The tools as the main process receives them: texts plus each schema as JSON Schema. */
export function agentToolSpecs(tools: readonly AgentTool[]): AgentToolSpec[] {
  return tools.map(({ name, description, label, detail, inputSchema }) => {
    const { $schema: _, ...schema } = z.toJSONSchema(inputSchema ?? noArgs, { io: "input" });
    return { name, description, label, detail, inputSchema: schema };
  });
}

/** The commands the agent may call right now (`agent` set, `when` holds). */
export function currentAgentTools(commands: CommandService): AgentTool[] {
  return agentTools(commands.all(), commands.holds);
}

/**
 * Runs the command behind the tool `name` on behalf of the agent: parses
 * `args` with the command's schema and returns the command's result.
 */
export async function callAgentTool(
  commands: CommandService,
  turn: AgentTurn,
  name: string,
  args: unknown,
): Promise<unknown> {
  const tool = currentAgentTools(commands).find((item) => item.name === name);
  if (!tool) throw new Error(`No tool named ${name}.`);
  const parsed = (tool.inputSchema ?? noArgs).parse(args ?? {});
  return commands.execute(tool.id, parsed, { source: "agent", ...turn });
}
