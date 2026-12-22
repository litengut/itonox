import { readPreference, writePreference } from "@nox/core/preferences";

const lastKindKey = "lastNoteKind";

/**
 * The editors load on demand, once the library says which note is open. For
 * the kind that was open last time, start that load now so it runs alongside
 * reading the library instead of after it.
 */
export function warmLastEditor() {
  const kind = readPreference(lastKindKey);
  if (kind === "canvas") void import("@nox/canvas/Canvas").catch(() => {});
  else if (kind === "interactive")
    void import("@nox/interactive/renderer/InteractiveView").catch(() => {});
}

/** Records the kind of the note being shown, for `warmLastEditor` at the next start. */
export function rememberEditor(kind: unknown) {
  if (typeof kind === "string" && readPreference(lastKindKey) !== kind)
    writePreference(lastKindKey, kind);
}

/** Loads the pieces opened by a keystroke once the app is idle, so the first use doesn't wait for them. */
export function warmOnIdle() {
  const load = () => {
    void import("@nox/sidebar/ui/CommandPalette").catch(() => {});
  };
  if ("requestIdleCallback" in window) requestIdleCallback(load, { timeout: 3000 });
  else setTimeout(load, 1000);
}
