/**
 * Command arguments arrive as `unknown` (a palette choice, a menu target, a
 * key binding, the agent). These read one field and check its type, so a
 * command never trusts the shape it was handed.
 */
function field(args: unknown, key: string): unknown {
  if (typeof args !== "object" || args === null || !(key in args))
    throw new Error(`Missing argument "${key}".`);
  return Reflect.get(args, key);
}

export function stringArg(args: unknown, key: string): string {
  const value = field(args, key);
  if (typeof value !== "string") throw new Error(`Argument "${key}" must be a string.`);
  return value;
}

export function numberArg(args: unknown, key: string): number {
  const value = field(args, key);
  if (typeof value !== "number") throw new Error(`Argument "${key}" must be a number.`);
  return value;
}
