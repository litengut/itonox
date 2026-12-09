/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";

export const isMac =
  typeof navigator !== "undefined" && navigator.platform.startsWith("Mac");

/** "⌘⇧J" on macOS, "Ctrl+Shift+J" elsewhere, from shortcuts like "Shift+J". */
export function shortcutLabel(shortcut: string) {
  return isMac ? `⌘${shortcut.replace("Shift+", "⇧")}` : `Ctrl+${shortcut}`;
}

/** Zen's sidebar shortcuts: "⌃⌥C" on macOS, "Ctrl+Alt+C" elsewhere. */
export function ctrlAltLabel(key: string) {
  return isMac ? `⌃⌥${key}` : `Ctrl+Alt+${key}`;
}

export function Kbd(props: { children: JSX.Element; class?: string }) {
  return <kbd class={["kbd", props.class]}>{props.children}</kbd>;
}
