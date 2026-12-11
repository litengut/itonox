/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { cn } from "./cn";

/** A key cap: a soft chip tinted from the text color around it. */
export const kbdClass =
  "box-border inline-flex h-[18px] min-w-[18px] items-center justify-center gap-0.5 rounded-[5px] bg-[color-mix(in_oklch,currentColor_10%,transparent)] px-[5px] font-ui text-[10.5px] leading-none font-medium tracking-[0.02em] text-[color-mix(in_oklch,currentColor_70%,transparent)]";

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
  return <kbd class={cn(kbdClass, props.class)}>{props.children}</kbd>;
}
