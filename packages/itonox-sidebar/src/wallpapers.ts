/**
 * Line-art wallpapers for the window: thin lines on the space's tinted
 * ground, every fifth line a little stronger (like the index lines on a
 * topographic map).
 *
 * Each wallpaper is drawn once, on first use, into two transparent images
 * (all lines, and the index lines), sized to the screen so resizing never
 * redraws. They are published on `:root` as `--wp-<id>-fine`,
 * `--wp-<id>-index` and `--wp-<id>-ready`; a tint layer points its
 * `--wallpaper-*` variables at them (see tint.ts), and zen.css uses them as
 * masks over the space's line colors. Switching or blending spaces therefore
 * only changes CSS variables.
 */

import { itonox } from "@itonox/core/bridge";
import { traceShape } from "./wallpaperShapes";

export const wallpapers = {
  contours: { label: "Contours" },
  dunes: { label: "Dunes" },
  tides: { label: "Tides" },
  ripples: { label: "Ripples" },
  strata: { label: "Strata" },
  currents: { label: "Currents" },
  plain: { label: "Plain" },
} as const;

export type Wallpaper = keyof typeof wallpapers;

export const wallpaperNames: readonly Wallpaper[] = [
  "contours",
  "dunes",
  "tides",
  "ripples",
  "strata",
  "currents",
  "plain",
];

export const defaultWallpaper: Wallpaper = "contours";

export const isWallpaper = (value: unknown): value is Wallpaper =>
  typeof value === "string" && Object.hasOwn(wallpapers, value);

/**
 * A wallpaper as a space stores it: a pattern, optionally followed by the
 * seed of a generated variation ("contours" or "contours:48213"). Without a
 * seed the pattern draws its original layout.
 */
export type WallpaperId = Wallpaper | `${Wallpaper}:${number}`;

const maxSeed = 2 ** 31 - 1;

/** Split a stored wallpaper into its pattern and seed, if it is valid. */
export function parseWallpaperId(
  value: unknown,
): { pattern: Wallpaper; seed?: number } | undefined {
  if (typeof value !== "string") return undefined;
  const [pattern, seed, ...rest] = value.split(":");
  if (rest.length || !isWallpaper(pattern)) return undefined;
  if (seed === undefined) return { pattern };
  if (pattern === "plain" || !/^[1-9]\d{0,9}$/.test(seed)) return undefined;
  const n = Number(seed);
  return n <= maxSeed ? { pattern, seed: n } : undefined;
}

export const isWallpaperId = (value: unknown): value is WallpaperId =>
  parseWallpaperId(value) !== undefined;

export const resolveWallpaperId = (value: unknown): WallpaperId =>
  isWallpaperId(value) ? value : defaultWallpaper;

/** The pattern a stored wallpaper draws. */
export const wallpaperPattern = (id: WallpaperId): Wallpaper =>
  parseWallpaperId(id)?.pattern ?? defaultWallpaper;

/** A stable seed made from any text (FNV-1a). */
export function seedFrom(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return 1 + (hash % (maxSeed - 1));
}

/**
 * Give an unseeded wallpaper a seed of its own, made from `owner` (such as
 * a space id), so every space draws a different picture of its pattern.
 */
export function seedWallpaper(id: WallpaperId, owner: string): WallpaperId {
  const parsed = parseWallpaperId(id);
  if (!parsed || parsed.pattern === "plain" || parsed.seed !== undefined) return id;
  return `${parsed.pattern}:${seedFrom(`${owner}/${parsed.pattern}`)}`;
}

/** A new random variation of `pattern`. */
export function generateWallpaper(pattern: Wallpaper): WallpaperId {
  if (pattern === "plain") return pattern;
  return `${pattern}:${1 + Math.floor(Math.random() * (maxSeed - 1))}`;
}

function trace(
  wallpaper: Exclude<Wallpaper, "plain">,
  seed: number,
  width: number,
  height: number,
  step: number,
) {
  return traceShape(wallpaper, seed, width, height, step, () => new Path2D());
}

/** The name a drawn wallpaper's CSS variables use. */
const drawKey = (id: WallpaperId) => id.replace(":", "-");

function strokeCanvas(path: Path2D, width: number, height: number, scale: number, lineWidth: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  ctx.scale(scale, scale);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(path);
  return canvas;
}

async function toObjectUrl(canvas: HTMLCanvasElement | undefined) {
  if (!canvas) return undefined;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  // Free the bitmap now instead of waiting for GC.
  canvas.width = 0;
  canvas.height = 0;
  return blob ? URL.createObjectURL(blob) : undefined;
}

function whenIdle() {
  return new Promise<void>((resolve) => {
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(() => resolve(), { timeout: 1000 });
    } else setTimeout(resolve, 30);
  });
}

/*
 * The wallpaper is drawn in screen points, not CSS pixels, so page zoom
 * (Cmd -/+) never scales its lines: a zoomed page shows the same image with
 * its size and position divided by the zoom factor. While the window is
 * maximized it also starts at the display's corner instead of the window's,
 * so its lines continue the same wallpaper set as the desktop picture.
 */
type Origin = { x: number; y: number; scale: number };
let origin: Origin | undefined;
let originReady: Promise<void> | undefined;
let size: { width: number; height: number } | undefined;
const placed = { size: "", position: "" };

/** CSS pixels per screen point. */
const zoom = () =>
  origin ? (window.devicePixelRatio || 1) / origin.scale : 1;

function place() {
  const z = zoom();
  const position = origin && (origin.x || origin.y)
    ? `${-origin.x / z}px ${-origin.y / z}px`
    : "0px 0px";
  if (position !== placed.position) {
    // Only the tint layers get the position, so a move restyles nothing else.
    for (const layer of document.querySelectorAll<HTMLElement>(".window-tint"))
      layer.style.setProperty("--wallpaper-position", position);
    placed.position = position;
  }
  if (!size) return;
  const css = `${size.width / z}px ${size.height / z}px`;
  if (css !== placed.size) {
    document.documentElement.style.setProperty("--wallpaper-size", css);
    placed.size = css;
  }
}

/** Follow the window's place on its display and the page zoom. */
export function anchorWallpaper() {
  // A layer that was just mounted has no position yet.
  placed.position = "";
  place();
  if (originReady || !itonox?.windowOrigin) return;
  const update = (next: Origin) => {
    origin = next;
    place();
  };
  itonox.onWindowOrigin(update);
  // Page zoom changes devicePixelRatio and fires a resize.
  window.addEventListener("resize", place);
  originReady = itonox.windowOrigin().then(update, () => {});
}

/** Drawn wallpapers, oldest first, with the image URLs they hold. */
const drawn = new Map<string, string[]>();
// Generated variations each hold a screen-sized image, so only the most
// recently used ones are kept.
const keepDrawn = 12;
let queue = Promise.resolve();

function forget(key: string) {
  const urls = drawn.get(key);
  drawn.delete(key);
  for (const url of urls ?? []) URL.revokeObjectURL(url);
  const root = document.documentElement.style;
  for (const part of ["fine", "index", "ready"]) root.removeProperty(`--wp-${key}-${part}`);
}

/**
 * Draw `wallpaper` for the window if it has not been drawn yet. The lines
 * fade in once ready; calling it again is free.
 */
export function ensureWallpaper(wallpaper: WallpaperId) {
  const parsed = parseWallpaperId(wallpaper);
  if (!parsed || parsed.pattern === "plain") return;
  const { pattern } = parsed;
  const seed = parsed.seed ?? seedFrom(pattern);
  const key = drawKey(wallpaper);
  const known = drawn.get(key);
  // Mark it as recently used.
  drawn.delete(key);
  drawn.set(key, known ?? []);
  if (known) return;
  for (const old of drawn.keys()) {
    if (drawn.size <= keepDrawn) break;
    forget(old);
  }
  queue = queue.then(async () => {
    anchorWallpaper();
    await Promise.all([whenIdle(), originReady]);
    if (!drawn.has(key)) return;
    // The screen in points (CSS sizes times the zoom), at least the window.
    const z = zoom();
    const width = Math.ceil(Math.max(window.screen.width, window.innerWidth) * z);
    const height = Math.ceil(Math.max(window.screen.height, window.innerHeight) * z);
    const scale = Math.min(origin?.scale ?? (window.devicePixelRatio || 1), 2);
    const lines = trace(pattern, seed, width, height, 4);
    const fine = await toObjectUrl(strokeCanvas(lines.fine, width, height, scale, 1));
    const index = await toObjectUrl(strokeCanvas(lines.index, width, height, scale, 1.4));
    if (!fine || !index) return;
    if (!drawn.has(key)) {
      URL.revokeObjectURL(fine);
      URL.revokeObjectURL(index);
      return;
    }
    drawn.set(key, [fine, index]);
    size ??= { width, height };
    place();
    const root = document.documentElement.style;
    root.setProperty(`--wp-${key}-fine`, `url(${fine})`);
    root.setProperty(`--wp-${key}-index`, `url(${index})`);
    root.setProperty(`--wp-${key}-ready`, "1");
  });
}

/** Point a tint layer (or `:root`) at a wallpaper's images. */
export function applyWallpaper(style: CSSStyleDeclaration, wallpaper: WallpaperId) {
  if (wallpaperPattern(wallpaper) === "plain") {
    style.setProperty("--wallpaper-fine", "none");
    style.setProperty("--wallpaper-index", "none");
    style.setProperty("--wallpaper-ready", "0");
    return;
  }
  ensureWallpaper(wallpaper);
  const key = drawKey(wallpaper);
  style.setProperty("--wallpaper-fine", `var(--wp-${key}-fine, none)`);
  style.setProperty("--wallpaper-index", `var(--wp-${key}-index, none)`);
  style.setProperty("--wallpaper-ready", `var(--wp-${key}-ready, 0)`);
}

const thumbWidth = 1200;
const thumbHeight = 780;
const thumbs = new Map<WallpaperId, string>();

/**
 * A small preview of `wallpaper` (a whole window, scaled down) as a data URL
 * for use as a mask, so the picker shows it in the current line color.
 */
export function wallpaperThumb(wallpaper: WallpaperId, width: number, height: number): string {
  const cached = thumbs.get(wallpaper);
  if (cached) return cached;
  const parsed = parseWallpaperId(wallpaper);
  if (!parsed || parsed.pattern === "plain") return "none";
  const lines = trace(parsed.pattern, parsed.seed ?? seedFrom(parsed.pattern), thumbWidth, thumbHeight, 9);
  const scale = (Math.max(width / thumbWidth, height / thumbHeight)) * Math.min(window.devicePixelRatio || 1, 2);
  const both = new Path2D();
  both.addPath(lines.fine);
  both.addPath(lines.index);
  const canvas = strokeCanvas(both, thumbWidth, thumbHeight, scale, 1.1 / scale);
  const url = canvas ? `url(${canvas.toDataURL()})` : "none";
  // Keep the originals and a few recent variations.
  if (thumbs.size > 24) {
    for (const old of thumbs.keys()) {
      if (old.includes(":")) {
        thumbs.delete(old);
        break;
      }
    }
  }
  thumbs.set(wallpaper, url);
  return url;
}
