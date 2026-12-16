import { createSignal, flush, type Accessor } from "solid-js";
import { points } from "@itonox/core/extensions";
import type { KeybindingOverride } from "@itonox/core/commands";
import { readPreference, writePreference } from "@itonox/core/preferences";
import { keybindingOverridesKey, keybindingsKey } from "./helpers";

/**
 * The old shortcut ids that users could rebind, with the command that replaced
 * each and the keys it had by default. A rebind of the old kind replaced all
 * of the shortcut's default keys with one, so the migration unbinds them all.
 */
const migrated: Record<string, { command: string; defaults: string[] }> = {
  palette: { command: "workbench.palette", defaults: ["Mod+K"] },
  "all-notes": { command: "workbench.allNotes", defaults: ["Mod+O"] },
  "go-back": { command: "workbench.back", defaults: ["Mod+["] },
  "go-forward": { command: "workbench.forward", defaults: ["Mod+]"] },
  "reopen-tab": { command: "tabs.reopen", defaults: ["Mod+Shift+T"] },
  "close-tab": { command: "tabs.close", defaults: ["Mod+W"] },
  "new-canvas": { command: "notes.newCanvas", defaults: ["Mod+T", "Mod+N"] },
  "new-markdown": { command: "notes.newMarkdown", defaults: ["Mod+Shift+N"] },
  "import-file": { command: "workbench.import", defaults: ["Mod+Shift+O"] },
  "keep-note": { command: "tabs.keep", defaults: ["Mod+S"] },
  "note-info": { command: "note.info", defaults: ["Mod+I"] },
  "preview-markdown": { command: "note.previewMarkdown", defaults: ["Mod+Shift+P"] },
  "prev-space": { command: "spaces.previous", defaults: ["Mod+Alt+ArrowLeft"] },
  "next-space": { command: "spaces.next", defaults: ["Mod+Alt+ArrowRight"] },
  "toggle-compact": { command: "sidebar.toggleCompact", defaults: ["Ctrl+Alt+C", "Mod+Shift+B"] },
  "toggle-sidebar": { command: "sidebar.toggleCollapsed", defaults: ["Mod+Shift+E"] },
  "toggle-canvas-theme": { command: "canvas.toggleTheme", defaults: ["Alt+Shift+D"] },
  "add-tag": { command: "tags.add", defaults: ["Mod+Shift+A"] },
  "toggle-claude": { command: "claude.toggle", defaults: ["Mod+Shift+J", "Mod+Shift+R"] },
  "toggle-claude-fullscreen": { command: "claude.toggleFullscreen", defaults: ["Mod+Shift+F"] },
  "open-settings": { command: "workbench.settings", defaults: ["Mod+,"] },
  "git-sync": { command: "git.sync", defaults: ["Mod+Shift+G"] },
};

/** Converts the old `{ shortcutId: combo }` record ("" = unbound) to overrides. */
export function migrateKeybindings(old: unknown): KeybindingOverride[] {
  if (!old || typeof old !== "object" || Array.isArray(old)) return [];
  const result: KeybindingOverride[] = [];
  for (const [id, combo] of Object.entries(old as Record<string, unknown>)) {
    const target = migrated[id];
    if (!target || typeof combo !== "string") continue;
    for (const key of target.defaults)
      result.push({ command: target.command, key, remove: true });
    if (combo) result.push({ command: target.command, key: combo });
  }
  return result;
}

function isOverride(value: unknown): value is KeybindingOverride {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.command === "string" && typeof item.key === "string";
}

function readOverrides(): KeybindingOverride[] {
  const saved = readPreference(keybindingOverridesKey);
  if (Array.isArray(saved)) return saved.filter(isOverride);
  // One-time migration from the old record.
  const next = migrateKeybindings(readPreference(keybindingsKey));
  writePreference(keybindingOverridesKey, next);
  return next;
}

export type KeybindingOverrides = {
  overrides: Accessor<KeybindingOverride[]>;
  /** Replaces the command's default keys with `combo` ("" unbinds it). */
  set: (command: string, combo: string) => void;
  /** Back to the command's default keys. */
  reset: (command: string) => void;
  resetAll: () => void;
  isCustomized: (command: string) => boolean;
};

export function createKeybindingOverrides(): KeybindingOverrides {
  const [overrides, setOverrides] = createSignal<KeybindingOverride[]>(readOverrides());
  const save = (next: KeybindingOverride[]) => {
    setOverrides(next);
    writePreference(keybindingOverridesKey, next);
    flush();
  };
  const others = (command: string) =>
    overrides().filter((item) => item.command !== command);
  return {
    overrides,
    set(command, combo) {
      const defaults = points.keybindings
        .items()
        .filter((b) => b.command === command && b.args === undefined);
      const removals = defaults.map(
        (b): KeybindingOverride => ({ command, key: b.key, remove: true }),
      );
      save([
        ...others(command),
        ...removals,
        ...(combo ? [{ command, key: combo } as KeybindingOverride] : []),
      ]);
    },
    reset(command) {
      if (overrides().some((item) => item.command === command))
        save(others(command));
    },
    resetAll: () => save([]),
    isCustomized: (command) => overrides().some((item) => item.command === command),
  };
}
