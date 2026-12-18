/**
 * Window-session state that survives a page reload (Vite's dev reloads and
 * Cmd+R), but not closing the window.
 *
 * Spaces, tags, and preferences already live on disk. This keeps the rest of
 * what the user is looking at: open panels, the filter, unsent drafts,
 * navigation history, and each canvas's viewport. Everything is written once,
 * on `beforeunload`, from the getters registered with `persistInSession`.
 */

import { isRecord } from "./guards";

const storageKey = "itonox-session";

function readSaved(): Record<string, unknown> {
  try {
    const raw = sessionStorage.getItem(storageKey);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const saved = readSaved();
const getters = new Map<string, () => unknown>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    // Start from what was restored, so state whose owner has not registered
    // yet (a reload that lands while the app is still loading) carries over.
    const snapshot: Record<string, unknown> = { ...saved };
    for (const [name, get] of getters) {
      try {
        snapshot[name] = get();
      } catch (error) {
        console.error(`Could not keep "${name}" across reload:`, error);
      }
    }
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(snapshot));
    } catch {
      // Private mode or full storage: the reload just starts fresh.
    }
  });
}

/** The value saved under `name` before the last reload, if any. */
export function restoredFromSession<T>(name: string): T | undefined {
  return saved[name] as T | undefined;
}

/** Save `get()` under `name` when the page unloads. */
export function persistInSession(name: string, get: () => unknown) {
  getters.set(name, get);
}

// ------------------------------------------------------- canvas viewports

export type CanvasViewport = {
  scrollX: number;
  scrollY: number;
  zoom: number;
  viewBackgroundColor?: string;
  showBackgroundDots?: boolean;
};

const viewports = new Map<string, CanvasViewport>(
  Object.entries(restoredFromSession<Record<string, CanvasViewport>>("viewports") ?? {}),
);
persistInSession("viewports", () => Object.fromEntries(viewports));

export function canvasViewport(noteId: string) {
  return viewports.get(noteId);
}

export function rememberCanvasViewport(noteId: string, viewport: CanvasViewport) {
  viewports.set(noteId, viewport);
}
