import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { app, ipcMain, shell, type WebContents } from "electron";
import log from "electron-log/main";
import { LOG_MESSAGE_LIMIT, type LogLevel } from "@itonox/core/logFormat";

/**
 * App-wide logging, built on electron-log.
 *
 * Everything goes to one file, `main.log` in the OS logs folder
 * (~/Library/Logs/Nox on macOS), rotated at 5 MB into `main.old.log`:
 * - every `console.*` call in the main process,
 * - uncaught exceptions and unhandled rejections in the main process,
 * - Electron events such as a crashed renderer or child process,
 * - renderer logs, which arrive over `log:write` (see src/app/log.ts).
 *
 * Use `logger.scope("name")` to label lines from one part of the app.
 */
export const logger = log;

const LEVELS = new Set<LogLevel>(["error", "warn", "info", "debug"]);
/** Renderer lines accepted per second; the rest are counted and dropped. */
const RENDERER_RATE_LIMIT = 200;

export function logsFolder() {
  return app.getPath("logs");
}

export function logFile() {
  return path.join(logsFolder(), "main.log");
}

/**
 * Set up the log file and start capturing. Call once, early in main.ts and
 * after the app's name is set, since the logs folder is named after it.
 */
export function initLogging() {
  log.transports.file.resolvePathFn = () => logFile();
  log.transports.file.maxSize = 5 * 1024 * 1024;
  log.transports.file.level = "info";
  log.transports.console.level = app.isPackaged ? "warn" : "debug";
  // Message only, since the console already shows where a line came from.
  log.transports.console.format = "{scope} {text}";
  log.transports.file.format =
    "[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}]{scope} {text}";
  // No padding: "(onenote)" rather than a column of spaces on unscoped lines.
  log.scope.labelPadding = false;

  // Every console.* call in the main process now also lands in the file.
  Object.assign(console, log.functions);
  log.errorHandler.startCatching();
  log.eventLogger.startLogging();

  log.info(
    `Nox ${app.isPackaged ? app.getVersion() : "(development)"} starting (Electron ${process.versions.electron}, ${process.platform} ${process.arch})`,
  );
}

/**
 * Receive renderer log lines. Only the window's top frame may log: the
 * bridge never reaches interactive notes, and this check keeps it that way.
 */
export function registerLogIpc(isAppFrame: (sender: WebContents, frame: Electron.WebFrameMain | null) => boolean) {
  let windowStart = 0;
  let windowCount = 0;
  let dropped = 0;
  const rendererLog = log.scope("renderer");

  ipcMain.on("log:write", (event, entry: unknown) => {
    if (!isAppFrame(event.sender, event.senderFrame)) return;
    const { level, scope, message } = (entry ?? {}) as Record<string, unknown>;
    if (
      typeof level !== "string" ||
      !LEVELS.has(level as LogLevel) ||
      typeof message !== "string"
    ) {
      return;
    }
    const now = Date.now();
    if (now - windowStart >= 1000) {
      if (dropped) {
        rendererLog.warn(`Dropped ${dropped} renderer log lines (rate limit).`);
      }
      windowStart = now;
      windowCount = 0;
      dropped = 0;
    }
    if (++windowCount > RENDERER_RATE_LIMIT) {
      dropped++;
      return;
    }
    const label =
      typeof scope === "string" && /^[\w:.-]{1,40}$/.test(scope)
        ? scope
        : "renderer";
    log.scope(`ui:${label}`)[level as LogLevel](
      message.slice(0, LOG_MESSAGE_LIMIT),
    );
  });

  ipcMain.handle("logs:reveal", async () => {
    // Show the file itself when it exists, else open the (new) folder.
    if (existsSync(logFile())) {
      shell.showItemInFolder(logFile());
    } else {
      await fs.mkdir(logsFolder(), { recursive: true });
      await shell.openPath(logsFolder());
    }
    return logFile();
  });
}
