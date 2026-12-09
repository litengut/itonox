import type { AgentEvent } from "../../bridge";
import type { Note } from "../notes";
import {
  defaultTagColor,
  loadTagColor,
  loadTagIcon,
  type Category,
} from "../sidebarModel";
import { parseTagQuery } from "../tagQuery";
import type { SavedQuery } from "./spaces";
import type { IndexLogEntry, LiveTurn } from "./types";

export const isMac =
  typeof navigator !== "undefined" && navigator.platform.startsWith("Mac");

export const autoIndexKey = "itonox-auto-index";
export const autoTagKey = "itonox-auto-tag";
export const indexLogKey = "itonox-index-log";
export const categoryKey = "itonox-sidebar-categories";
export const appearanceKey = "itonox-appearance";
export const savedQueriesKey = "itonox-sidebar-queries";
export const sidebarModeKey = "itonox-sidebar-mode";
export const sidebarWidthKey = "itonox-sidebar-width";
export const sidebarCollapsedKey = "itonox-sidebar-collapsed";
export const sidebarCollapsedStyleKey = "itonox-sidebar-collapsed-style";

export const minSidebarWidth = 200;
export const maxSidebarWidth = 420;

export function readStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}

/** Strip Electron's "Error invoking remote method" prefix from an error. */
export function readableError(error: unknown) {
  return String(error instanceof Error ? error.message : error).replace(
    /^(Error: )?Error invoking remote method '[^']+': Error: /,
    "",
  );
}

export function loadIndexLog(): IndexLogEntry[] {
  try {
    const value = JSON.parse(readStorage(indexLogKey) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function loadFlag(key: string) {
  return readStorage(key) !== "off";
}

export function saveFlag(key: string, value: boolean) {
  writeStorage(key, value ? "on" : "off");
}

export function applyAgentEvent(turn: LiveTurn, event: AgentEvent): LiveTurn {
  if (event.noteId !== turn.noteId) return turn;
  if (event.text !== undefined) return { ...turn, text: event.text };
  const step = event.step;
  if (!step) return turn;
  const index = turn.steps.findIndex((item) => item.id === step.id);
  const steps =
    index < 0
      ? [...turn.steps, step]
      : turn.steps.map((item, i) => (i === index ? step : item));
  return { ...turn, steps };
}

export function loadCategories(): Category[] {
  try {
    const categories: unknown = JSON.parse(readStorage(categoryKey) ?? "[]");
    if (!Array.isArray(categories)) return [];
    return categories.flatMap((entry) => {
      if (typeof entry === "string")
        return { tag: entry, color: defaultTagColor(entry), icon: "Tag" as const };
      if (typeof entry?.tag !== "string") return [];
      return {
        tag: entry.tag,
        color: loadTagColor(entry.color) ?? defaultTagColor(entry.tag),
        icon: loadTagIcon(entry.icon),
        ...(typeof entry.folder === "boolean" && { folder: entry.folder }),
      };
    });
  } catch {
    return [];
  }
}

/** The pre-spaces saved queries (folders), validated like the old sidebar did. */
export function loadSavedQueries(): SavedQuery[] {
  try {
    const saved: unknown = JSON.parse(readStorage(savedQueriesKey) ?? "[]");
    if (!Array.isArray(saved)) return [];
    const queries = new Map<string, SavedQuery>();
    for (const entry of saved) {
      const expression =
        typeof entry === "string" ? entry.trim() : entry?.expression;
      if (
        typeof expression !== "string" ||
        !expression.trim() ||
        !parseTagQuery(expression).match
      )
        continue;
      const name = typeof entry?.name === "string" ? entry.name.trim() : "";
      queries.set(expression, {
        expression,
        name: name || expression,
        ...(entry?.tree === true && { tree: true }),
      });
    }
    return [...queries.values()];
  } catch {
    return [];
  }
}

export function clampSidebarWidth(width: number) {
  return Math.round(Math.max(minSidebarWidth, Math.min(maxSidebarWidth, width)));
}

export function loadSidebarWidth() {
  const saved = Number(readStorage(sidebarWidthKey));
  return Number.isFinite(saved) && saved > 0
    ? clampSidebarWidth(saved)
    : Math.max(208, Math.min(296, Math.round(window.innerWidth * 0.23)));
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const hasTag = (note: Note, tag: string) =>
  !!note.tags?.some((value) => value.toLowerCase() === tag.toLowerCase());
