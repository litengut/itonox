import type { AgentEvent } from "../../bridge";
import type { Note } from "../notes";
import {
  defaultTagColor,
  loadTagColor,
  loadTagIcon,
  type Category,
} from "../sidebarModel";
import { normalizeTag, parseTagQuery } from "../tagQuery";
import { readPreference, writePreference } from "./preferences";
import type { SavedQuery } from "./spaces";
import type { IndexLogEntry, LiveTurn } from "./types";

export const isMac =
  typeof navigator !== "undefined" && navigator.platform.startsWith("Mac");

export const autoIndexKey = "autoIndex";
export const autoTagKey = "autoTag";
export const indexLogKey = "indexLog";
export const categoryKey = "itonox-sidebar-categories";
export const appearanceKey = "appearance";
export const savedQueriesKey = "itonox-sidebar-queries";
export const sidebarModeKey = "sidebarMode";
export const sidebarWidthKey = "sidebarWidth";
export const sidebarCollapsedKey = "sidebarCollapsed";
export const sidebarCollapsedStyleKey = "sidebarCollapsedStyle";
export const tabLayoutKey = "tabLayout";
export const keybindingsKey = "keybindings";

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
  const value = readPreference<unknown>(indexLogKey, "itonox-index-log");
  return Array.isArray(value) ? (value as IndexLogEntry[]) : [];
}

export function loadFlag(key: string) {
  const value = readPreference<boolean | string>(key);
  if (typeof value === "boolean") return value;
  return value !== "off";
}

export function saveFlag(key: string, value: boolean) {
  writePreference(key, value);
}

export function applyAgentEvent(turn: LiveTurn, event: AgentEvent): LiveTurn {
  if (event.chatId !== turn.chatId) return turn;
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

export function parseCategories(categories: unknown): Category[] {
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
      ...(Array.isArray(entry.parents) && {
        parents: [
          ...new Set<string>(
            entry.parents
              .filter((item: unknown) => typeof item === "string")
              .map(normalizeTag)
              .filter(Boolean),
          ),
        ],
      }),
    };
  });
}

export function loadCategories(): Category[] {
  try {
    return parseCategories(JSON.parse(readStorage(categoryKey) ?? "[]"));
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
  const saved = Number(
    readPreference<number | string>(sidebarWidthKey, "itonox-sidebar-width"),
  );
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
