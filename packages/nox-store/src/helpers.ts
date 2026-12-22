export const appearanceKey = "appearance";
/** The old `{ shortcutId: combo }` record; read once to migrate. */
export const keybindingsKey = "keybindings";
export const keybindingOverridesKey = "keybindingOverrides";

export function readStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
