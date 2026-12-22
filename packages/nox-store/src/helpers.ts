import { readPreference } from "@nox/core/preferences";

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

export function clampSidebarWidth(width: number) {
  return Math.round(Math.max(minSidebarWidth, Math.min(maxSidebarWidth, width)));
}

export function loadSidebarWidth() {
  const saved = Number(
    readPreference(sidebarWidthKey),
  );
  return Number.isFinite(saved) && saved > 0
    ? clampSidebarWidth(saved)
    : Math.max(208, Math.min(296, Math.round(window.innerWidth * 0.23)));
}
