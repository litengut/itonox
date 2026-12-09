import { spaceThemes, type SpaceTheme } from "../app/spaces";

type Tint = { h: number; c: number };

function applyTint(style: CSSStyleDeclaration, tint: Tint) {
  style.setProperty("--space-h", String(Math.round(tint.h * 100) / 100));
  style.setProperty("--space-c", String(Math.round(tint.c * 10000) / 10000));
}

/**
 * Tint the window background and the sidebar (the `.live-tint` elements, see
 * styles/zen.css) without touching the rest. Cheap enough for every frame of
 * a swipe; `setSpaceTint` hands the tint back to the root once it settles.
 */
export function setWindowTint(tint: Tint) {
  for (const element of document.querySelectorAll<HTMLElement>(".live-tint"))
    applyTint(element.style, tint);
}

/**
 * Set the whole window's tint, for the active space. This restyles every
 * element, so call it once per switch, not while a swipe is in progress.
 */
export function setSpaceTint(tint: Tint) {
  applyTint(document.documentElement.style, tint);
  for (const element of document.querySelectorAll<HTMLElement>(".live-tint")) {
    element.style.removeProperty("--space-h");
    element.style.removeProperty("--space-c");
  }
}

export function themeTint(theme: SpaceTheme) {
  return spaceThemes[theme];
}
