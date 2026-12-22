import { nox } from "./bridge";
import type { Preferences } from "@nox/library/types";
import type { Json } from "./properties/types";

/** Key-value preferences; `undefined` removes the key. */
export type PreferenceStore = {
  /** Untrusted: narrow or parse the value. */
  get: (key: string) => unknown;
  set: (key: string, value: Json | undefined) => void;
};

let cache: Preferences | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let unloadHooked = false;

function hasBridge() {
  return (
    typeof nox?.loadPreferencesSync === "function" &&
    typeof nox?.savePreferences === "function"
  );
}

function readStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function persistNow() {
  if (!cache || !hasBridge()) return;
  const snapshot = { ...cache };
  void nox.savePreferences(snapshot).catch((error) => {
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
  return (cache ??= { ...nox.loadPreferencesSync() });
}

/** A saved preference, untrusted: narrow or parse it before use. */
export function readPreference(key: string): unknown {
  if (hasBridge()) {
    return ensureCache()[key];
  }
  const raw = readStorage(key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function writePreference(
  key: string,
  value: unknown,
) {
  if (hasBridge()) {
    const prefs = ensureCache();
    if (value === undefined) delete prefs[key];
    else prefs[key] = value;
    scheduleSave();
    return;
  }
  try {
    if (value === undefined) localStorage.removeItem(key);
    else
      localStorage.setItem(
        key,
        typeof value === "string" ? value : JSON.stringify(value),
      );
  } catch {}
}
