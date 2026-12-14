import { hasBridge, itonox } from "./bridge";
import { formatLogArgs, type LogLevel } from "./logFormat";

/**
 * Renderer logging. Lines still print in DevTools, and are also sent to the
 * main process, which writes them to the app log file (see logger.ts).
 *
 * `installRendererLogging()` forwards console.warn/console.error and uncaught
 * errors there.
 */

/** The console before forwarding was installed, so lines aren't sent twice. */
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
