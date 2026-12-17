import type { TagColor, TagHue } from "@itonox/property-types/look";

/**
 * Fallback sRGB hex colors for Tailwind 500-shade hues (used in non-DOM
 * environments like unit tests, or if a CSS variable is unavailable).
 */
const FALLBACK_HUE_HEX: Record<TagHue, string> = {
  red: "#ef4444",
  orange: "#f97316",
  amber: "#f59e0b",
  yellow: "#eab308",
  lime: "#84cc16",
  green: "#22c55e",
  emerald: "#10b981",
  teal: "#14b8a6",
  cyan: "#06b6d4",
  sky: "#0ea5e9",
  blue: "#3b82f6",
  indigo: "#6366f1",
  violet: "#8b5cf6",
  purple: "#a855f7",
  fuchsia: "#d946ef",
  pink: "#ec4899",
  rose: "#f43f5e",
  slate: "#64748b",
  gray: "#6b7280",
  zinc: "#71717a",
  neutral: "#737373",
  stone: "#78716c",
  mauve: "#7c6f7e",
  olive: "#737a5b",
  mist: "#6b7c85",
  taupe: "#7d726a",
};

const resolvedCache = new Map<string, string>();
let colorCtx: CanvasRenderingContext2D | null | undefined;

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0");
}

function cssColorToHex(cssValue: string): string | null {
  const trimmed = cssValue.trim();
  if (!trimmed) return null;
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();

  if (typeof document === "undefined") return null;
  if (colorCtx === undefined) {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      colorCtx = canvas.getContext("2d", { willReadFrequently: true });
    } catch {
      colorCtx = null;
    }
  }
  if (!colorCtx) return null;

  try {
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = "#000000";
    colorCtx.fillStyle = trimmed;
    colorCtx.fillRect(0, 0, 1, 1);
    const data = colorCtx.getImageData(0, 0, 1, 1).data;
    return `#${toHexByte(data[0]!)}${toHexByte(data[1]!)}${toHexByte(data[2]!)}`;
  } catch {
    return null;
  }
}

/**
 * Resolves a Tailwind `TagColor` (e.g. `"sky-500"`) into an sRGB `#rrggbb` hex
 * string by reading `--color-<tagColor>` from the document stylesheet and
 * converting via canvas (handling `oklch(...)` in Tailwind v4).
 */
export function resolveTagColorHex(color: TagColor): string {
  const cached = resolvedCache.get(color);
  if (cached) return cached;

  if (typeof document !== "undefined" && typeof getComputedStyle === "function") {
    const cssVar = getComputedStyle(document.documentElement)
      .getPropertyValue(`--color-${color}`)
      .trim();
    const hex = cssVar ? cssColorToHex(cssVar) : null;
    if (hex) {
      resolvedCache.set(color, hex);
      return hex;
    }
  }

  const hue = color.split("-")[0] as TagHue;
  const fallback = FALLBACK_HUE_HEX[hue] ?? "#3b82f6";
  resolvedCache.set(color, fallback);
  return fallback;
}
