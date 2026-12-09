import type { Preferences } from "../../bridge";

const legacyPreferenceKeys = [
  { key: "appearance", legacy: "itonox-appearance", type: "string" },
  { key: "sidebarMode", legacy: "itonox-sidebar-mode", type: "string" },
  { key: "sidebarWidth", legacy: "itonox-sidebar-width", type: "number" },
  { key: "sidebarCollapsed", legacy: "itonox-sidebar-collapsed", type: "boolean" },
  {
    key: "sidebarCollapsedStyle",
    legacy: "itonox-sidebar-collapsed-style",
    type: "string",
  },
  { key: "queryTreeOpen", legacy: "itonox-query-tree-open", type: "json" },
  { key: "claudeWidth", legacy: "itonox-claude-width", type: "number" },
  { key: "claudeModel", legacy: "itonox-claude-model", type: "string" },
  { key: "claudeEffort", legacy: "itonox-claude-effort", type: "string" },
  { key: "autoIndex", legacy: "itonox-auto-index", type: "flag" },
  { key: "autoTag", legacy: "itonox-auto-tag", type: "flag" },
  { key: "lastOpened", legacy: "itonox-last-opened", type: "json" },
  { key: "indexLog", legacy: "itonox-index-log", type: "json" },
  { key: "oneNoteSyncLog", legacy: "itonox-onenote-sync-log", type: "json" },
] as const;

let cache: Preferences | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let unloadHooked = false;

function hasBridge() {
  return (
    typeof window !== "undefined" &&
    typeof window.itonox?.loadPreferencesSync === "function" &&
    typeof window.itonox?.savePreferences === "function"
  );
}

function readLegacy(legacy: string) {
  try {
    return localStorage.getItem(legacy);
  } catch {
    return null;
  }
}

function migrateFromLocalStorage(): Preferences {
  const migrated: Preferences = {};
  for (const entry of legacyPreferenceKeys) {
    const raw = readLegacy(entry.legacy);
    if (raw === null) continue;
    if (entry.type === "string") {
      migrated[entry.key] = raw;
    } else if (entry.type === "number") {
      const value = Number(raw);
      if (Number.isFinite(value)) migrated[entry.key] = value;
    } else if (entry.type === "boolean") {
      migrated[entry.key] = raw === "true";
    } else if (entry.type === "flag") {
      migrated[entry.key] = raw !== "off";
    } else {
      try {
        migrated[entry.key] = JSON.parse(raw);
      } catch {}
    }
  }
  return migrated;
}

function persistNow() {
  if (!cache || !hasBridge()) return;
  const snapshot = { ...cache };
  void window.itonox.savePreferences(snapshot).catch((error) => {
    console.error("Failed to save preferences:", error);
  });
}

function scheduleSave() {
  if (!hasBridge()) return;
  if (!unloadHooked && typeof window !== "undefined") {
    unloadHooked = true;
    window.addEventListener("beforeunload", flushPreferences);
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    persistNow();
  }, 150);
}

export function flushPreferences() {
  if (saveTimer !== undefined) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    persistNow();
  }
}

function ensureCache(): Preferences {
  if (cache !== null) return cache;
  const saved = window.itonox.loadPreferencesSync();
  if (saved !== null) {
    cache = { ...saved };
    return cache;
  }
  cache = migrateFromLocalStorage();
  persistNow();
  return cache;
}

export function readPreference<T>(key: string, legacyKey?: string): T | undefined {
  if (hasBridge()) {
    return ensureCache()[key] as T | undefined;
  }
  const raw = readLegacy(legacyKey ?? key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return raw as unknown as T;
  }
}

export function writePreference(
  key: string,
  value: unknown,
  legacyKey?: string,
) {
  if (hasBridge()) {
    const prefs = ensureCache();
    if (value === undefined) delete prefs[key];
    else prefs[key] = value;
    scheduleSave();
    return;
  }
  const storageKey = legacyKey ?? key;
  try {
    if (value === undefined) localStorage.removeItem(storageKey);
    else
      localStorage.setItem(
        storageKey,
        typeof value === "string" ? value : JSON.stringify(value),
      );
  } catch {}
}
