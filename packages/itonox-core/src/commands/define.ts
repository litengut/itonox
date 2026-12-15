import type { z, ZodObject, ZodRawShape } from "zod";
import type { CommandContext, CommandSpec } from "./types";

type CommandBase<Id extends string> = Omit<CommandSpec<Id>, "args" | "run">;

/**
 * Defines a command. With an `args` schema, `run` receives the schema's
 * output (the caller parses; the agent bridge does), so handlers never
 * cast their arguments. The result is the plain `CommandSpec` to contribute.
 */
export function defineCommand<const Id extends string, Shape extends ZodRawShape>(
  spec: CommandBase<Id> & {
    args: ZodObject<Shape>;
    run(args: z.output<ZodObject<Shape>>, ctx: CommandContext): unknown;
  },
): CommandSpec<Id>;
export function defineCommand<const Id extends string>(
  spec: CommandBase<Id> & Pick<CommandSpec<Id>, "run"> & { args?: undefined },
): CommandSpec<Id>;
export function defineCommand(spec: CommandSpec): CommandSpec {
  return spec;
}
