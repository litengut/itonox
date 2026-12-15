import { isMac } from "./platform";

export type ShortcutCategory =
  | "Navigation"
  | "Notes"
  | "Workspace"
  | "Claude & sync";

export interface ShortcutDefinition {
  id: string;
  label: string;
  category: ShortcutCategory;
  /** Canonical key combos like "Mod+Shift+J" or "Ctrl+Alt+C". */
  defaultKeys: string[];
  /** Human-readable context constraint, like VS Code's "When" column. */
  when: string;
  /** Whether the user can rebind/clear this shortcut. */
  rebindable: boolean;
  /** Display-only keycap arrays for non-rebindable range shortcuts (e.g. ⌘1–9). */
  displayCaps?: string[][];
}

/**
 * Single source of truth for all keyboard shortcuts in the app.
 * IDs match commands in `commands.ts` and handlers in `shortcuts.ts`.
 */
export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  // Navigation
  {
    id: "palette",
    label: "Command palette",
    category: "Navigation",
    defaultKeys: ["Mod+K"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "all-notes",
    label: "All notes",
    category: "Navigation",
    defaultKeys: ["Mod+O"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "go-back",
    label: "Go back",
    category: "Navigation",
    defaultKeys: ["Mod+["],
    when: "Outside Excalidraw",
    rebindable: true,
  },
  {
    id: "go-forward",
    label: "Go forward",
    category: "Navigation",
    defaultKeys: ["Mod+]"],
    when: "Outside Excalidraw",
    rebindable: true,
  },
  {
    id: "switch-tab-digit",
    label: "Switch to tab 1–8 / last tab",
    category: "Navigation",
    defaultKeys: [],
    when: "Global",
    rebindable: false,
    displayCaps: [isMac ? ["⌘", "1–9"] : ["Ctrl", "1–9"]],
  },
  {
    id: "cycle-tabs",
    label: "Next / previous tab",
    category: "Navigation",
    defaultKeys: [],
    when: "Global",
    rebindable: false,
    displayCaps: isMac
      ? [
          ["⌃", "Tab"],
          ["⌃", "⇧", "Tab"],
        ]
      : [
          ["Ctrl", "Tab"],
          ["Ctrl", "Shift", "Tab"],
        ],
  },
  {
    id: "reopen-tab",
    label: "Reopen closed tab",
    category: "Navigation",
    defaultKeys: ["Mod+Shift+T"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "close-tab",
    label: "Close active note tab",
    category: "Navigation",
    defaultKeys: ["Mod+W"],
    when: "Active note",
    rebindable: true,
  },

  // Notes
  {
    id: "new-canvas",
    label: "New canvas",
    category: "Notes",
    defaultKeys: ["Mod+T", "Mod+N"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "new-markdown",
    label: "New Markdown note",
    category: "Notes",
    defaultKeys: ["Mod+Shift+N"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "import-file",
    label: "Import PDF, Markdown, or Excalidraw",
    category: "Notes",
    defaultKeys: ["Mod+Shift+O"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "keep-note",
    label: "Keep note open",
    category: "Notes",
    defaultKeys: ["Mod+S"],
    when: "Active note",
    rebindable: true,
  },
  {
    id: "preview-markdown",
    label: "Preview / edit Markdown",
    category: "Notes",
    defaultKeys: ["Mod+Shift+P"],
    when: "Markdown note",
    rebindable: true,
  },

  // Workspace
  {
    id: "prev-space",
    label: "Previous space",
    category: "Workspace",
    defaultKeys: ["Mod+Alt+ArrowLeft"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "next-space",
    label: "Next space",
    category: "Workspace",
    defaultKeys: ["Mod+Alt+ArrowRight"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "toggle-compact",
    label: "Toggle compact mode",
    category: "Workspace",
    defaultKeys: ["Ctrl+Alt+C", "Mod+Shift+B"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "toggle-sidebar",
    label: "Collapse / expand sidebar",
    category: "Workspace",
    defaultKeys: ["Mod+Shift+E"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "toggle-canvas-theme",
    label: "Toggle canvas theme",
    category: "Workspace",
    defaultKeys: ["Alt+Shift+D"],
    when: "Canvas note",
    rebindable: true,
  },
  {
    id: "add-tag",
    label: "Add tag",
    category: "Workspace",
    defaultKeys: ["Mod+Shift+A"],
    when: "Global",
    rebindable: true,
  },

  // Claude & sync
  {
    id: "toggle-claude",
    label: "Show / hide Claude",
    category: "Claude & sync",
    defaultKeys: ["Mod+Shift+J", "Mod+Shift+R"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "toggle-claude-fullscreen",
    label: "Full-screen Claude",
    category: "Claude & sync",
    defaultKeys: ["Mod+Shift+F"],
    when: "Global",
    rebindable: true,
  },
  {
    id: "open-settings",
    label: "Settings",
    category: "Claude & sync",
    defaultKeys: ["Mod+,"],
    when: "Global",
    rebindable: true,
  },
];

export const SHORTCUT_BY_ID = new Map(
  SHORTCUT_DEFINITIONS.map((def) => [def.id, def]),
);

/** Lets an extension contribute a shortcut, listed just before `before`. */
export function registerShortcut(
  def: ShortcutDefinition,
  before?: string,
): () => void {
  const index = SHORTCUT_DEFINITIONS.findIndex((item) => item.id === before);
  SHORTCUT_DEFINITIONS.splice(
    index < 0 ? SHORTCUT_DEFINITIONS.length : index,
    0,
    def,
  );
  SHORTCUT_BY_ID.set(def.id, def);
  return () => {
    const at = SHORTCUT_DEFINITIONS.indexOf(def);
    if (at >= 0) SHORTCUT_DEFINITIONS.splice(at, 1);
    SHORTCUT_BY_ID.delete(def.id);
  };
}

const MODIFIER_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "AltGraph",
  "CapsLock",
]);

const CODE_TO_KEY: Record<string, string> = {
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Space",
};

/**
 * Convert a KeyboardEvent into a canonical combo string like "Mod+Shift+J"
 * or "Ctrl+Alt+C". Returns null for bare modifier presses.
 */
export function eventToKeyCombo(event: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;

  const parts: string[] = [];
  if (isMac) {
    if (event.metaKey) parts.push("Mod");
    if (event.ctrlKey) parts.push("Ctrl");
  } else {
    if (event.ctrlKey) parts.push("Mod");
    if (event.metaKey) parts.push("Meta");
  }
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");

  // On macOS, Alt transforms event.key into special characters (e.g. Option+C -> ç),
  // so use the physical event.code for letters, digits, and punctuation.
  let mainKey = "";
  if (event.code.startsWith("Key") && event.code.length === 4) {
    mainKey = event.code.slice(3).toUpperCase();
  } else if (event.code.startsWith("Digit") && event.code.length === 6) {
    mainKey = event.code.slice(5);
  } else if (CODE_TO_KEY[event.code]) {
    mainKey = CODE_TO_KEY[event.code];
  } else if (event.key === " ") {
    mainKey = "Space";
  } else if (event.key.length === 1) {
    mainKey = event.key.toUpperCase();
  } else {
    mainKey = event.key;
  }

  if (!mainKey) return null;
  parts.push(mainKey);
  return parts.join("+");
}

const CAP_SYMBOLS_MAC: Record<string, string> = {
  Mod: "⌘",
  Ctrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
  Meta: "⌘",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Enter: "↵",
  Backspace: "⌫",
  Delete: "⌦",
  Escape: "Esc",
  Space: "Space",
  Tab: "Tab",
};

const CAP_SYMBOLS_OTHER: Record<string, string> = {
  Mod: "Ctrl",
  Ctrl: "Ctrl",
  Alt: "Alt",
  Shift: "Shift",
  Meta: "Meta",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Enter: "Enter",
  Backspace: "Backspace",
  Delete: "Del",
  Escape: "Esc",
  Space: "Space",
  Tab: "Tab",
};

/** Split a canonical combo string into individual platform-aware keycaps. */
export function keyComboToCaps(combo: string): string[] {
  if (!combo) return [];
  const map = isMac ? CAP_SYMBOLS_MAC : CAP_SYMBOLS_OTHER;
  return combo.split("+").map((part) => map[part] ?? part);
}

/** Compact label for command palette / tooltips (e.g. "⌘⇧J" or "Ctrl+Shift+J"). */
export function keyComboToLabel(combo: string): string {
  const caps = keyComboToCaps(combo);
  return isMac ? caps.join("") : caps.join("+");
}

/** Resolve the active combos for a shortcut id given user overrides. */
export function getEffectiveKeys(
  id: string,
  overrides: Record<string, string>,
): string[] {
  if (Object.prototype.hasOwnProperty.call(overrides, id)) {
    const value = overrides[id];
    return value ? [value] : [];
  }
  return SHORTCUT_BY_ID.get(id)?.defaultKeys ?? [];
}

/** Label of a shortcut's first active combo, if it has one. */
export function shortcutLabel(id: string, overrides: Record<string, string>) {
  const first = getEffectiveKeys(id, overrides)[0];
  return first ? keyComboToLabel(first) : undefined;
}

/** Whether the user has customized (or unbound) this shortcut. */
export function isCustomized(
  id: string,
  overrides: Record<string, string>,
): boolean {
  return Object.prototype.hasOwnProperty.call(overrides, id);
}
