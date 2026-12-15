import type { ZodType } from "zod";
import type { CommandSpec } from "./types";

const idPattern = /^[a-z][a-z0-9-]*(\.[A-Za-z0-9-]+)+$/;
const hostOwners = new Set(["core", "workbench"]);

/** Error message for an invalid command, or undefined. */
export function validateCommand(
  command: Pick<CommandSpec, "id">,
  extensionId: string,
): string | undefined {
  if (!idPattern.test(command.id))
    return `Command id "${command.id}" must be namespaced "owner.name"`;
  const owner = command.id.slice(0, command.id.indexOf("."));
  if (!hostOwners.has(owner) && owner !== extensionId)
    return `Command "${command.id}" must start with "${extensionId}."`;
  return undefined;
}

/** Whether the palette lists the command. */
export function visibleInPalette(
  command: CommandSpec,
  isTrue: (when?: string) => boolean,
): boolean {
  return command.palette !== false && isTrue(command.when);
}

export type AgentTool = {
  /** The id of the command that runs when the tool is called. */
  id: string;
  /** The tool name the model sees. */
  name: string;
  description: string;
  label: string;
  detail?: readonly string[];
  inputSchema?: ZodType;
};

/** Commands the agent may call (`agent` set, `when` holds), as tool specs. */
export function agentTools(
  commands: readonly CommandSpec[],
  isTrue: (when?: string) => boolean,
): AgentTool[] {
  return commands.flatMap((command) =>
    command.agent && isTrue(command.when)
      ? [
          {
            id: command.id,
            name: command.agent.name ?? command.id,
            description: command.agent.description,
            label: command.agent.label,
            detail: command.agent.detail,
            inputSchema: command.args,
          },
        ]
      : [],
  );
}
