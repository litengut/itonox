import { spaceThemes, type SpaceTheme } from "../app/spaces";

export type Tint = { h: number; c: number };

let baseLayer: HTMLElement | null = null;
let nextLayer: HTMLElement | null = null;
let nextLayerKey = "";
let settleTimer: ReturnType<typeof setTimeout> | undefined;

function layers() {
  if (!baseLayer || !baseLayer.isConnected) {
    baseLayer = document.querySelector<HTMLElement>(".window-tint");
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

function tintKey(tint: Tint) {
  return `${tint.h}:${tint.c}`;
}

/**
 * Crossfade toward `neighbor` during a trackpad swipe using GPU-composited
 * `opacity` on `.window-tint-next`. Sets `--space-h`/`--space-c` on the overlay
 * only once per neighbor instead of repainting full-screen gradients or
 * restyling the sidebar on every frame.
 */
export function setSwipeTintCrossfade(neighbor: Tint | null, progress: number) {
  clearTimeout(settleTimer);
  const { next } = layers();
  if (!next) return;
  next.style.transition = "none";
  if (!neighbor || progress <= 0) {
    next.style.opacity = "0";
    return;
  }
  const key = tintKey(neighbor);
  if (key !== nextLayerKey) {
    applyTint(next.style, neighbor);
    nextLayerKey = key;
  }
  next.style.opacity = String(Math.max(0, Math.min(1, progress)));
}

/**
 * Smoothly finish or cancel a swipe crossfade on the GPU compositor.
 */
export function settleSwipeTint(target: Tint, durationMs = 220) {
  clearTimeout(settleTimer);
  const { base, next } = layers();
  if (next) {
    const key = tintKey(target);
    if (key === nextLayerKey) {
      next.style.transition = `opacity ${durationMs}ms var(--ease-out)`;
      next.style.opacity = "1";
    } else {
      next.style.transition = `opacity ${durationMs}ms var(--ease-out)`;
      next.style.opacity = "0";
    }
  }
  settleTimer = setTimeout(() => {
    settleTimer = undefined;
    if (base) applyTint(base.style, target);
    if (next) {
      next.style.transition = "none";
      next.style.opacity = "0";
    }
    applyTint(document.documentElement.style, target);
  }, durationMs + 30);
}

/**
 * Set the whole window's tint immediately (used on initial mount).
 */
export function setSpaceTint(tint: Tint) {
  clearTimeout(settleTimer);
  const { base, next } = layers();
  applyTint(document.documentElement.style, tint);
  if (base) applyTint(base.style, tint);
  if (next) {
    next.style.transition = "none";
    next.style.opacity = "0";
  }
}

/**
 * Crossfade to a new space's tint on click/shortcut using the GPU overlay,
 * then hand off to `:root` once the animation settles.
 */
export function transitionSpaceTint(tint: Tint, durationMs = 220) {
  clearTimeout(settleTimer);
  const { base, next } = layers();
  if (!next) {
    setSpaceTint(tint);
    return;
  }
  const key = tintKey(tint);
  if (key !== nextLayerKey) {
    next.style.transition = "none";
    next.style.opacity = "0";
    applyTint(next.style, tint);
    nextLayerKey = key;
    // Force the starting opacity=0 frame before transitioning to 1.
    void next.offsetWidth;
  }
  next.style.transition = `opacity ${durationMs}ms var(--ease-out)`;
  next.style.opacity = "1";
  settleTimer = setTimeout(() => {
    settleTimer = undefined;
    if (base) applyTint(base.style, tint);
    next.style.transition = "none";
    next.style.opacity = "0";
    applyTint(document.documentElement.style, tint);
  }, durationMs + 30);
}

export function themeTint(theme: SpaceTheme) {
  return spaceThemes[theme];
}
