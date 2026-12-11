/**
 * Formatting shared by the main-process and renderer loggers. Plain
 * TypeScript, so both sides can import it.
 */

/** Longest message written to the log, so a runaway value can't flood it. */
export const LOG_MESSAGE_LIMIT = 20_000;

/**
 * An error with its whole cause chain (code, message and the top of each
 * stack). Node keeps the reason a request failed on `cause`, and the plain
 * message alone ("fetch failed") hides it.
 */
export function formatError(error: unknown): string {
  const lines: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current !== undefined && current !== null && depth < 6; depth++) {
    const prefix = depth ? "caused by: " : "";
    if (!(current instanceof Error)) {
      lines.push(`${prefix}${String(current)}`);
      break;
    }
    const code = (current as { code?: unknown }).code;
    lines.push(
      `${prefix}${current.name}${typeof code === "string" ? ` [${code}]` : ""}: ${current.message}`,
    );
    if (current.stack) {
      lines.push(
        ...current.stack
          .split("\n")
          .filter((line) => /^\s+at /.test(line))
          .slice(0, 8)
          .map((line) => `    ${line.trim()}`),
      );
    }
    current = (current as { cause?: unknown }).cause;
  }
  return lines.join("\n");
}

/** One log argument as text: errors with their causes, objects as JSON. */
export function formatLogArg(arg: unknown): string {
  if (arg instanceof Error) return formatError(arg);
  if (typeof arg === "string") return arg;
  if (arg === undefined) return "undefined";
  if (typeof arg === "function") return `[function ${arg.name || "anonymous"}]`;
  try {
    return JSON.stringify(arg) ?? String(arg);
  } catch {
    return String(arg);
  }
}

/** Log arguments joined into one message, capped at LOG_MESSAGE_LIMIT. */
export function formatLogArgs(args: unknown[]): string {
  const text = args.map(formatLogArg).join(" ");
  return text.length > LOG_MESSAGE_LIMIT
    ? `${text.slice(0, LOG_MESSAGE_LIMIT)}… (${text.length - LOG_MESSAGE_LIMIT} more characters)`
    : text;
}

export type LogLevel = "error" | "warn" | "info" | "debug";

/** A renderer log line on its way to the main process. */
export type RendererLogEntry = {
  level: LogLevel;
  scope: string;
  message: string;
};
