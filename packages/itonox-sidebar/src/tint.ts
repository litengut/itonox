import { writePreference } from "@itonox/core/preferences";
import type { Space } from "@itonox/core/spaces";
import {
  customThemeFromLook,
  libraryThemeId,
  resolveSpaceTheme,
  spaceThemes,
  type SpaceCustomTheme,
  type SpaceTheme,
} from "./themes";
import { anchorWallpaper, applyWallpaper, resolveWallpaperId, seedWallpaper } from "./wallpapers";

export type Tint = SpaceCustomTheme;

let baseLayer: HTMLElement | null = null;
let nextLayer: HTMLElement | null = null;
let baseLayerKey = "";
let nextLayerKey = "";
let settleTimer: ReturnType<typeof setTimeout> | undefined;
// True while the sidebar's horizontal scroll (a swipe or a smooth programmatic
// slide) owns the tint, so the blend follows scroll distance, never a clock.
let scrollDriving = false;

/** Mark the tint as driven by the sidebar scroll until it settles. */
export function claimScrollTint() {
  scrollDriving = true;
}

/** Hand the tint back once the sidebar scroll has settled. */
export function releaseScrollTint() {
  scrollDriving = false;
}

export function isScrollDrivingTint() {
  return scrollDriving;
}

function layers() {
  if (!baseLayer || !baseLayer.isConnected) {
    baseLayer = document.querySelector<HTMLElement>(".window-tint");
    baseLayerKey = "";
    anchorWallpaper();
  }
  if (!nextLayer || !nextLayer.isConnected) {
    nextLayer = document.querySelector<HTMLElement>(".window-tint-next");
    nextLayerKey = "";
  }
  return { base: baseLayer, next: nextLayer };
}

/**
 * The wallpaper a tint draws. Spaces seed theirs by id (see `spaceTint`);
 * anything still unseeded here is the Library drawer's.
 */
const tintWallpaper = (tint: Tint) =>
  seedWallpaper(resolveWallpaperId(tint.wallpaper), libraryThemeId);

function applyTint(style: CSSStyleDeclaration, tint: Tint) {
  // Always write every token explicitly. Removing one would make a
  // `.window-tint` layer inherit the root's value, which `:root` computed from
  // the *current* space's hue (e.g. `--space-h2: calc(var(--space-h) + 28)`),
  // so a blend would fade toward a mix of the old and new themes.
  const round = (value: number, places: number) =>
    String(Math.round(value * places) / places);
  style.setProperty("--space-h", round(tint.h, 100));
  style.setProperty("--space-c", round(tint.c, 10000));
  style.setProperty("--space-h2", round(tint.h2 ?? tint.h + 28, 100));
  style.setProperty("--space-c2", round(tint.c2 ?? tint.c, 10000));
  style.setProperty("--space-h3", round(tint.h3 ?? tint.h - 30, 100));
  style.setProperty("--space-c3", round(tint.c3 ?? tint.c, 10000));
  style.setProperty("--space-l", round(tint.l ?? 0, 1000));
  style.setProperty("--win-angle", `${Math.round(tint.angle ?? 160)}deg`);
  if (tint.grain !== undefined)
    style.setProperty("--grain-amount", round(tint.grain, 1000));
  else style.removeProperty("--grain-amount");
  applyWallpaper(style, tintWallpaper(tint));
}

/**
 * Set the root tint and remember it, so public/boot.js can paint this
 * gradient on the next launch before the app's scripts load.
 */
function applyRootTint(tint: Tint) {
  applyTint(document.documentElement.style, tint);
  writePreference("windowTint", tint);
}

function tintKey(tint: Tint) {
  return [
    tint.h,
    tint.c,
    tint.h2 ?? "",
    tint.c2 ?? "",
    tint.h3 ?? "",
    tint.c3 ?? "",
    tint.l ?? "",
    tint.angle ?? "",
    tint.grain ?? "",
    tintWallpaper(tint),
  ].join(":");
}

/**
 * Blend between two adjacent space tints during native horizontal scroll using
 * GPU-composited `opacity` on `.window-tint-next`. Custom properties are only
 * written when the pair of spaces changes, never on every scroll frame.
 */
export function setScrollTint(from: Tint, to: Tint | null, progress: number) {
  clearTimeout(settleTimer);
  scrollDriving = true;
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
  scrollDriving = false;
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

export function themeTint(theme: SpaceTheme): Tint {
  // Spell out all three gradient hues, including the ones derived from the
  // base, so the theme editor shows a draggable stop for each hue on screen.
  const preset: Tint = spaceThemes[theme];
  return {
    h: preset.h,
    c: preset.c,
    h2: preset.h2 ?? (preset.h + 28) % 360,
    h3: preset.h3 ?? (preset.h + 330) % 360,
  };
}

export function spaceTint(space: Pick<Space, "id" | "look">): Tint {
  const tint =
    customThemeFromLook(space.look) ?? themeTint(resolveSpaceTheme(space.look.theme));
  return { ...tint, wallpaper: seedWallpaper(resolveWallpaperId(space.look.wallpaper), space.id) };
}
