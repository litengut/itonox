import { app, screen, type BrowserWindow, type Rectangle } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type WindowState = {
  bounds: Rectangle;
  maximized?: boolean;
  fullScreen?: boolean;
};

const stateFile = () => path.join(app.getPath("userData"), "window-state.json");

function isRectangle(value: unknown): value is Rectangle {
  if (!value || typeof value !== "object") return false;
  const { x, y, width, height } = value as Record<string, unknown>;
  return [x, y, width, height].every(
    (n) => typeof n === "number" && Number.isFinite(n),
  );
}

function intersects(a: Rectangle, b: Rectangle) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/**
 * The last saved window frame, like macOS's frame autosave: position and size
 * come back as they were, unless the display they were on is gone, in which
 * case the size is kept (fitted to the primary display) and the window is
 * centered.
 */
export function loadWindowState(
  minimum: { width: number; height: number },
): WindowState | undefined {
  let saved: Partial<WindowState>;
  try {
    saved = JSON.parse(readFileSync(stateFile(), "utf8"));
  } catch {
    return undefined;
  }
  if (!isRectangle(saved.bounds)) return undefined;
  const { x, y, width, height } = saved.bounds;
  const bounds = {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(minimum.width, Math.round(width)),
    height: Math.max(minimum.height, Math.round(height)),
  };
  const visible = screen
    .getAllDisplays()
    .some((display) => intersects(bounds, display.workArea));
  if (!visible) {
    const { workArea } = screen.getPrimaryDisplay();
    bounds.width = Math.min(bounds.width, workArea.width);
    bounds.height = Math.min(bounds.height, workArea.height);
    bounds.x = workArea.x + Math.round((workArea.width - bounds.width) / 2);
    bounds.y = workArea.y + Math.round((workArea.height - bounds.height) / 2);
  }
  return {
    bounds,
    maximized: saved.maximized === true,
    fullScreen: saved.fullScreen === true,
  };
}

/** Saves the window's frame whenever it changes and when it closes. */
export function trackWindowState(window: BrowserWindow) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    if (window.isDestroyed()) return;
    const state: WindowState = {
      bounds: window.getNormalBounds(),
      maximized: window.isMaximized(),
      fullScreen: window.isFullScreen(),
    };
    try {
      mkdirSync(path.dirname(stateFile()), { recursive: true });
      writeFileSync(stateFile(), JSON.stringify(state));
    } catch (error) {
      console.error("Could not save window state:", error);
    }
  };
  const scheduleSave = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  };
  for (const event of [
    "resize",
    "move",
    "maximize",
    "unmaximize",
    "enter-full-screen",
    "leave-full-screen",
  ] as const) {
    window.on(event as "resize", scheduleSave);
  }
  window.on("close", save);
}
