import { hasBridge, itonox } from "./bridge";
import { formatLogArgs, type LogLevel } from "./logFormat";

/**
 * Renderer logging. Lines still print in DevTools, and are also sent to the
 * main process, which writes them to the app log file (see logger.ts).
 *
 * Use `createLogger("name")` for a scoped logger. `installRendererLogging()`
 * also forwards console.warn/console.error and uncaught errors, so problems
 * from code that doesn't use a logger still reach the file.
 */

/** The console before forwarding was installed, so loggers don't log twice. */
const original = {
  error: console.error.bind(console),
  warn: console.warn.bind(console),
  info: console.info.bind(console),
  debug: console.debug.bind(console),
};

function send(level: LogLevel, scope: string, args: unknown[]) {
  if (!hasBridge()) return;
  try {
    itonox.log({ level, scope, message: formatLogArgs(args) });
  } catch {
    // Logging must never break the caller.
  }
}

export type Logger = Record<LogLevel, (...args: unknown[]) => void>;

export function createLogger(scope: string): Logger {
  const make =
    (level: LogLevel) =>
    (...args: unknown[]) => {
      original[level](`[${scope}]`, ...args);
      send(level, scope, args);
    };
  return {
    error: make("error"),
    warn: make("warn"),
    info: make("info"),
    debug: make("debug"),
  };
}

let installed = false;

export function installRendererLogging() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  console.error = (...args: unknown[]) => {
    original.error(...args);
    send("error", "console", args);
  };
  // Development builds warn constantly (Solid's reactivity diagnostics), so
  // only built apps forward console warnings; errors are always forwarded.
  if (!import.meta.env?.DEV) {
    console.warn = (...args: unknown[]) => {
      original.warn(...args);
      send("warn", "console", args);
    };
  }
  window.addEventListener("error", (event) => {
    const where = event.filename
      ? ` (${event.filename}:${event.lineno}:${event.colno})`
      : "";
    send("error", "uncaught", [
      `Uncaught error${where}:`,
      event.error ?? event.message,
    ]);
  });
  window.addEventListener("unhandledrejection", (event) => {
    send("error", "uncaught", ["Unhandled promise rejection:", event.reason]);
  });
}
