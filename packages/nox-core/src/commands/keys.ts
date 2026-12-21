import { isMac } from "../platform";

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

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
 * Convert a KeyboardEvent into a canonical combo string like "Mod+Shift+J".
 * Returns null for bare modifier presses.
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

  // On macOS, Alt transforms event.key into special characters (Option+C -> ç),
  // so use the physical event.code for letters, digits, and punctuation.
  let mainKey = "";
  if (event.code.startsWith("Key") && event.code.length === 4) {
    mainKey = event.code.slice(3).toUpperCase();
  } else if (event.code.startsWith("Digit") && event.code.length === 6) {
    mainKey = event.code.slice(5);
  } else if (CODE_TO_KEY[event.code]) {
    mainKey = CODE_TO_KEY[event.code]!;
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
  Mod: "⌘", Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Meta: "⌘",
  ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓",
  Enter: "↵", Backspace: "⌫", Delete: "⌦", Escape: "Esc", Space: "Space", Tab: "Tab",
};

const CAP_SYMBOLS_OTHER: Record<string, string> = {
  Mod: "Ctrl", Ctrl: "Ctrl", Alt: "Alt", Shift: "Shift", Meta: "Meta",
  ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓",
  Enter: "Enter", Backspace: "Backspace", Delete: "Del", Escape: "Esc", Space: "Space", Tab: "Tab",
};

/** Split a canonical combo string into platform-aware keycaps. */
export function keyComboToCaps(combo: string): string[] {
  if (!combo) return [];
  const map = isMac ? CAP_SYMBOLS_MAC : CAP_SYMBOLS_OTHER;
  return combo.split("+").map((part) => map[part] ?? part);
}

/** Compact label for palette / tooltips ("⌘⇧J" or "Ctrl+Shift+J"). */
export function keyComboToLabel(combo: string): string {
  const caps = keyComboToCaps(combo);
  return isMac ? caps.join("") : caps.join("+");
}

const MODIFIER_ORDER = ["Mod", "Ctrl", "Meta", "Alt", "Shift"];
const MODIFIER_ALIASES: Record<string, string> = {
  cmd: "Mod", command: "Mod", mod: "Mod", ctrl: "Ctrl", control: "Ctrl",
  meta: "Meta", alt: "Alt", option: "Alt", opt: "Alt", shift: "Shift",
};

/** Canonical form of a combo: modifiers in fixed order, single letters upper-case. */
export function normalizeCombo(combo: string): string {
  const parts = combo.split("+").filter(Boolean);
  const mods = new Set<string>();
  let main = "";
  parts.forEach((part, index) => {
    const mod = MODIFIER_ALIASES[part.toLowerCase()];
    if (mod && (index < parts.length - 1)) mods.add(mod);
    else main = part.length === 1 ? part.toUpperCase() : part;
  });
  return [...MODIFIER_ORDER.filter((m) => mods.has(m)), main].filter(Boolean).join("+");
}

/** "All notes (⌘O)": the title with its key label, or the title alone without one. */
export function titleWithKey(title: string, label: string): string {
  return label ? `${title} (${label})` : title;
}
