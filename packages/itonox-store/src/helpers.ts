import type { AgentEvent } from "@itonox/agent/types";
import { readPreference, writePreference } from "@itonox/core/preferences";
import type { IndexLogEntry, LiveTurn } from "./types";

export const autoIndexKey = "autoIndex";
export const autoTagKey = "autoTag";
export const indexLogKey = "indexLog";
export const appearanceKey = "appearance";
export const sidebarModeKey = "sidebarMode";
export const sidebarWidthKey = "sidebarWidth";
export const sidebarCollapsedKey = "sidebarCollapsed";
export const sidebarCollapsedStyleKey = "sidebarCollapsedStyle";
export const tabLayoutKey = "tabLayout";
/** The old `{ shortcutId: combo }` record; read once to migrate. */
export const keybindingsKey = "keybindings";
export const keybindingOverridesKey = "keybindingOverrides";

export const minSidebarWidth = 200;
export const maxSidebarWidth = 420;

export function readStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function loadIndexLog(): IndexLogEntry[] {
  const value = readPreference<unknown>(indexLogKey);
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

export function clampSidebarWidth(width: number) {
  return Math.round(Math.max(minSidebarWidth, Math.min(maxSidebarWidth, width)));
}

export function loadSidebarWidth() {
  const saved = Number(
    readPreference<number | string>(sidebarWidthKey),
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

