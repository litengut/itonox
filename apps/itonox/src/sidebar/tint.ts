import { spaceThemes, type SpaceTheme } from "../app/spaces";

type Tint = { h: number; c: number };

let cachedLiveTargets: HTMLElement[] | null = null;
let rootTintTimer: ReturnType<typeof setTimeout> | undefined;

function liveTargets(): HTMLElement[] {
  if (
    cachedLiveTargets &&
    cachedLiveTargets.length > 0 &&
    cachedLiveTargets.every((el) => el.isConnected)
  ) {
    return cachedLiveTargets;
  }
  cachedLiveTargets = Array.from(
    document.querySelectorAll<HTMLElement>(".live-tint"),
  );
  return cachedLiveTargets;
}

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
  clearTimeout(rootTintTimer);
  for (const element of liveTargets()) applyTint(element.style, tint);
}

/**
 * Set the whole window's tint, for the active space. This restyles every
 * element, so call it once per switch, not while a swipe is in progress.
 */
export function setSpaceTint(tint: Tint) {
  clearTimeout(rootTintTimer);
  applyTint(document.documentElement.style, tint);
  for (const element of liveTargets()) {
    element.style.removeProperty("--space-h");
    element.style.removeProperty("--space-c");
  }
}

/**
 * Immediately tint the window background and sidebar, then hand the tint to
 * `:root` once `delayMs` has elapsed so a space-switch slide animation doesn't
 * stall on a full-document style recalculation on frame 1.
 */
export function transitionSpaceTint(tint: Tint, delayMs = 400) {
  setWindowTint(tint);
  rootTintTimer = setTimeout(() => {
    rootTintTimer = undefined;
    setSpaceTint(tint);
  }, delayMs);
}

export function themeTint(theme: SpaceTheme) {
  return spaceThemes[theme];
}
