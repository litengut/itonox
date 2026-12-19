import { isRecord } from "@itonox/core/guards";
import type { SpaceLook } from "@itonox/core/spaces";
import { isWallpaperId, type WallpaperId } from "./wallpapers";

/** Space colors. `h` and `c` are the OKLCH hue and chroma of the window tint. */
export const spaceThemes = {
  // Hues from the app icon: indigo sky, violet clouds. Night sets its own
  // gradient stops; the default shift of 30° down from the base lands on cyan.
  night: { label: "Nox", h: 275, c: 0.09, h2: 300, h3: 285 },
  sand: { label: "Sand", h: 70, c: 0.06 },
  dune: { label: "Dune", h: 45, c: 0.08 },
  rose: { label: "Rose", h: 10, c: 0.07 },
  plum: { label: "Plum", h: 330, c: 0.06 },
  lavender: { label: "Lavender", h: 290, c: 0.06 },
  ocean: { label: "Ocean", h: 240, c: 0.06 },
  lagoon: { label: "Lagoon", h: 200, c: 0.06 },
  sage: { label: "Sage", h: 150, c: 0.05 },
  moss: { label: "Moss", h: 120, c: 0.06 },
  ash: { label: "Ash", h: 260, c: 0.012 },
} as const;

export type SpaceTheme = keyof typeof spaceThemes;

export const spaceThemeNames: readonly SpaceTheme[] = [
  "night",
  "sand",
  "dune",
  "rose",
  "plum",
  "lavender",
  "ocean",
  "lagoon",
  "sage",
  "moss",
  "ash",
];

export const isSpaceTheme = (value: unknown): value is SpaceTheme =>
  typeof value === "string" && Object.hasOwn(spaceThemes, value);

export const resolveSpaceTheme = (theme: string): SpaceTheme =>
  isSpaceTheme(theme) ? theme : "night";

/** Per-space custom gradient & grain settings (Zen-style theme editor). */
export type SpaceCustomTheme = {
  /** Primary OKLCH hue (0–360). */
  h: number;
  /** Primary OKLCH chroma (0–0.18). */
  c: number;
  /** Optional second gradient stop (hue 0–360, chroma 0–0.18). */
  h2?: number;
  c2?: number;
  /** Optional third radial highlight stop (hue 0–360, chroma 0–0.18). */
  h3?: number;
  c3?: number;
  /** Linear gradient angle in degrees (0–360). Defaults to 160. */
  angle?: number;
  /** Lightness shift (-0.12 to +0.12). Defaults to 0. */
  l?: number;
  /** Grain intensity (0–1). Defaults to 0.625 (Zen's 10/16). */
  grain?: number;
  /**
   * Line pattern on the window. Spaces keep it on `SpaceLook.wallpaper`
   * (see `spaceTint`); the Library drawer keeps it here.
   */
  wallpaper?: WallpaperId;
};

export const defaultGrain = 10 / 16;

/** Theme-editor target id for the Library drawer, which has its own theme. */
export const libraryThemeId = "library";

/** The Library drawer's theme until one is picked: Nox. */
export function defaultLibraryTint(): SpaceCustomTheme {
  const { h, c, h2, h3 } = spaceThemes.night;
  return { h, c, h2, h3 };
}

export const defaultCustomTheme = defaultLibraryTint;

/** Generate a fresh, harmonious 2-stop Zen-style random gradient theme. */
export function randomSpaceTheme(): SpaceCustomTheme {
  const h = Math.round(Math.random() * 360);
  const c = Math.round((0.055 + Math.random() * 0.075) * 1000) / 1000;
  // Analogous or split-complementary offset so the gradient stays cohesive.
  const dir = Math.random() < 0.5 ? 1 : -1;
  const offset = 35 + Math.random() * 85;
  const h2 = Math.round((((h + dir * offset) % 360) + 360) % 360);
  const c2 = Math.round((0.055 + Math.random() * 0.075) * 1000) / 1000;
  return { h, c, h2, c2, grain: defaultGrain };
}

/** Icon names a space can use; the sidebar maps them to Lucide icons. */
export const spaceIcons = [
  "Sparkles",
  "Briefcase",
  "BookOpen",
  "GraduationCap",
  "FlaskConical",
  "Code",
  "PenTool",
  "Lightbulb",
  "Heart",
  "Home",
  "Globe",
  "Music",
  "Camera",
  "Leaf",
  "Mountain",
  "Rocket",
] as const;

export type SpaceIcon = (typeof spaceIcons)[number];

export const isSpaceIcon = (value: unknown): value is SpaceIcon =>
  spaceIcons.some((icon) => icon === value);

export const resolveSpaceIcon = (icon: string): SpaceIcon =>
  isSpaceIcon(icon) ? icon : "Sparkles";

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const wrapHue = (value: number) => ((value % 360) + 360) % 360;

/** Sanitize a saved customTheme object, returning undefined if invalid. */
export function parseCustomTheme(raw: unknown): SpaceCustomTheme | undefined {
  if (!isRecord(raw)) return undefined;
  const obj = raw;
  if (typeof obj.h !== "number" || !Number.isFinite(obj.h)) return undefined;
  if (typeof obj.c !== "number" || !Number.isFinite(obj.c)) return undefined;
  const out: SpaceCustomTheme = {
    h: Math.round(wrapHue(obj.h) * 100) / 100,
    c: Math.round(clamp(obj.c, 0, 0.18) * 10000) / 10000,
  };
  if (typeof obj.h2 === "number" && Number.isFinite(obj.h2)) {
    out.h2 = Math.round(wrapHue(obj.h2) * 100) / 100;
    if (typeof obj.c2 === "number" && Number.isFinite(obj.c2))
      out.c2 = Math.round(clamp(obj.c2, 0, 0.18) * 10000) / 10000;
  }
  if (typeof obj.h3 === "number" && Number.isFinite(obj.h3)) {
    out.h3 = Math.round(wrapHue(obj.h3) * 100) / 100;
    if (typeof obj.c3 === "number" && Number.isFinite(obj.c3))
      out.c3 = Math.round(clamp(obj.c3, 0, 0.18) * 10000) / 10000;
  }
  if (typeof obj.angle === "number" && Number.isFinite(obj.angle))
    out.angle = Math.round(wrapHue(obj.angle));
  if (typeof obj.l === "number" && Number.isFinite(obj.l))
    out.l = Math.round(clamp(obj.l, -0.12, 0.12) * 1000) / 1000;
  if (typeof obj.grain === "number" && Number.isFinite(obj.grain))
    out.grain = Math.round(clamp(obj.grain, 0, 1) * 1000) / 1000;
  if (isWallpaperId(obj.wallpaper)) out.wallpaper = obj.wallpaper;
  return out;
}

/** Convert a typed custom theme into `SpaceLook["custom"]`. */
export function customThemeToRecord(custom: SpaceCustomTheme): Record<string, number> {
  const out: Record<string, number> = { h: custom.h, c: custom.c };
  if (custom.h2 !== undefined) out.h2 = custom.h2;
  if (custom.c2 !== undefined) out.c2 = custom.c2;
  if (custom.h3 !== undefined) out.h3 = custom.h3;
  if (custom.c3 !== undefined) out.c3 = custom.c3;
  if (custom.angle !== undefined) out.angle = custom.angle;
  if (custom.l !== undefined) out.l = custom.l;
  if (custom.grain !== undefined) out.grain = custom.grain;
  return out;
}

/** Read a validated custom theme from `SpaceLook`, if present and valid. */
export function customThemeFromLook(look: SpaceLook): SpaceCustomTheme | undefined {
  return parseCustomTheme(look.custom);
}

/** Build a `SpaceLook` from a preset theme and optional custom/appearance overrides. */
export function spaceLookFrom(
  theme: SpaceTheme,
  custom?: SpaceCustomTheme,
  appearance?: SpaceLook["appearance"],
): SpaceLook {
  return {
    theme,
    ...(appearance ? { appearance } : {}),
    ...(custom ? { custom: customThemeToRecord(custom) } : {}),
  };
}

/** Return `look` updated to a preset theme (clearing any custom override). */
export function withLookTheme(look: SpaceLook, theme: SpaceTheme): SpaceLook {
  return {
    theme,
    ...(look.appearance ? { appearance: look.appearance } : {}),
    ...(look.wallpaper ? { wallpaper: look.wallpaper } : {}),
  };
}

/** Return `look` with its wallpaper (line pattern) changed. */
export function withLookWallpaper(look: SpaceLook, wallpaper: WallpaperId): SpaceLook {
  return { ...look, wallpaper };
}

/** Return `look` with its custom override replaced or cleared. */
export function withLookCustom(
  look: SpaceLook,
  custom: SpaceCustomTheme | undefined,
): SpaceLook {
  return {
    theme: look.theme,
    ...(look.appearance ? { appearance: look.appearance } : {}),
    ...(custom ? { custom: customThemeToRecord(custom) } : {}),
    ...(look.wallpaper ? { wallpaper: look.wallpaper } : {}),
  };
}

/** Return `look` with its per-space appearance updated. */
export function withLookAppearance(
  look: SpaceLook,
  appearance: SpaceLook["appearance"],
): SpaceLook {
  return {
    theme: look.theme,
    ...(appearance ? { appearance } : {}),
    ...(look.custom ? { custom: look.custom } : {}),
    ...(look.wallpaper ? { wallpaper: look.wallpaper } : {}),
  };
}
