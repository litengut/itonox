import { writePreference } from "../app/preferences";
import { spaceThemes, type SpaceTheme } from "../app/spaces";

export type Tint = { h: number; c: number };

let baseLayer: HTMLElement | null = null;
let nextLayer: HTMLElement | null = null;
let baseLayerKey = "";
let nextLayerKey = "";
let settleTimer: ReturnType<typeof setTimeout> | undefined;

function layers() {
  if (!baseLayer || !baseLayer.isConnected) {
    baseLayer = document.querySelector<HTMLElement>(".window-tint");
    baseLayerKey = "";
  }
  if (!nextLayer || !nextLayer.isConnected) {
    nextLayer = document.querySelector<HTMLElement>(".window-tint-next");
    nextLayerKey = "";
  }
  return { base: baseLayer, next: nextLayer };
}

function applyTint(style: CSSStyleDeclaration, tint: Tint) {
  style.setProperty("--space-h", String(Math.round(tint.h * 100) / 100));
  style.setProperty("--space-c", String(Math.round(tint.c * 10000) / 10000));
}

/**
 * Set the root tint and remember it, so public/boot.js can paint this
 * gradient on the next launch before the app's scripts load.
 */
function applyRootTint(tint: Tint) {
  applyTint(document.documentElement.style, tint);
  writePreference("windowTint", { h: tint.h, c: tint.c });
}

function tintKey(tint: Tint) {
  return `${tint.h}:${tint.c}`;
}

/**
 * Blend between two adjacent space tints during native horizontal scroll using
 * GPU-composited `opacity` on `.window-tint-next`. Custom properties are only
 * written when the pair of spaces changes, never on every scroll frame.
 */
export function setScrollTint(from: Tint, to: Tint | null, progress: number) {
  clearTimeout(settleTimer);
  const { base, next } = layers();
  if (base) {
    const key = tintKey(from);
    if (key !== baseLayerKey) {
      applyTint(base.style, from);
      baseLayerKey = key;
    }
  }
  if (!next) return;
  next.style.transition = "none";
  if (!to || progress <= 0.001) {
    next.style.opacity = "0";
    return;
  }
  const key = tintKey(to);
  if (key !== nextLayerKey) {
    applyTint(next.style, to);
    nextLayerKey = key;
  }
  next.style.opacity = String(Math.max(0, Math.min(1, progress)));
}

/**
 * Set the whole window's tint immediately (used on initial mount and after
 * a native scroll settles on a space).
 */
export function setSpaceTint(tint: Tint) {
  clearTimeout(settleTimer);
  const { base, next } = layers();
  applyRootTint(tint);
  if (base) {
    const key = tintKey(tint);
    if (key !== baseLayerKey) {
      applyTint(base.style, tint);
      baseLayerKey = key;
    }
  }
  if (next) {
    next.style.transition = "none";
    next.style.opacity = "0";
  }
}

/**
 * Crossfade to a new space's tint on click/shortcut using the GPU overlay,
 * then hand off to `:root` once the animation settles.
 */
export function transitionSpaceTint(tint: Tint, durationMs = 240) {
  clearTimeout(settleTimer);
  const { base, next } = layers();
  const key = tintKey(tint);
  if (!next || key === baseLayerKey) {
    setSpaceTint(tint);
    return;
  }
  if (key !== nextLayerKey) {
    next.style.transition = "none";
    next.style.opacity = "0";
    applyTint(next.style, tint);
    nextLayerKey = key;
    void next.offsetWidth;
  }
  next.style.transition = `opacity ${durationMs}ms var(--ease-out)`;
  next.style.opacity = "1";
  settleTimer = setTimeout(() => {
    settleTimer = undefined;
    if (base) {
      applyTint(base.style, tint);
      baseLayerKey = key;
    }
    next.style.transition = "none";
    next.style.opacity = "0";
    applyRootTint(tint);
  }, durationMs + 30);
}

export function themeTint(theme: SpaceTheme) {
  return spaceThemes[theme];
}
