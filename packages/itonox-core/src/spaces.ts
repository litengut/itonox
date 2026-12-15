/**
 * Spaces, after Zen's workspaces. Each space is its own sidebar: its own open
 * tabs, pinned notes, saved-query folders and color. Essentials (pinned
 * tiles at the very top) are shared by every space. Switching spaces with a
 * two-finger swipe or the space dots restores that space's last open note.
 *
 * Pure data and transitions, so the store and tests share them.
 */


import { isRecord } from "./guards";
import { z } from "zod";
import { createRegistry } from "./extensions";
export type SavedQuery = {
  expression: string;
  name: string;
  tree?: boolean;
  /** Property id the query's notes are grouped by, shown as branches. */
  groupBy?: string;
};

/** Saved-query folders a new space starts with. */
const defaultQueryRegistry = createRegistry<SavedQuery>();
export const defaultQueries = defaultQueryRegistry.items;
export const registerDefaultQuery = defaultQueryRegistry.register;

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
export const spaceThemeNames = Object.keys(spaceThemes) as SpaceTheme[];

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
};

export const defaultGrain = 10 / 16;

/** Theme-editor target id for the Library drawer, which has its own theme. */
export const libraryThemeId = "library";

/** The Library drawer's theme until one is picked: Nox. */
export function defaultLibraryTint(): SpaceCustomTheme {
  const { h, c, h2, h3 } = spaceThemes.night;
  return { h, c, h2, h3 };
}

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

export type SpaceAppearance = "auto" | "light" | "dark";

export type Space = {
  id: string;
  name: string;
  icon: SpaceIcon;
  theme: SpaceTheme;
  /** Per-space appearance override: follow system/default ("auto"), or force "light"/"dark". */
  appearance?: SpaceAppearance;
  /** Optional custom gradient/grain overrides on top of `theme`. */
  customTheme?: SpaceCustomTheme;
  /** Open tabs kept in this space, in sidebar order (note ids or the activity tab id). */
  tabs: string[];
  /** The preview tab: replaced by the next note opened with a single click. */
  preview: string | null;
  /** Pinned notes, shown above the separator. They stay when closed. */
  pinned: string[];
  /** Saved tag queries, shown as folders in the pinned area. */
  queries: SavedQuery[];
  /** The note (or activity tab) last shown in this space; null is All notes. */
  active: string | null;
};

export type SpacesState = {
  spaces: Space[];
  activeId: string;
  /** Pinned tiles at the top of every space. */
  essentials: string[];
};


export function newSpace(
  name: string,
  theme: SpaceTheme = "night",
  icon: SpaceIcon = "Sparkles",
  customTheme?: SpaceCustomTheme,
): Space {
  return {
    id: crypto.randomUUID(),
    name,
    icon,
    theme,
    ...(customTheme ? { customTheme } : {}),
    tabs: [],
    preview: null,
    pinned: [],
    queries: [],
    active: null,
  };
}

/** The first run: one space with the default saved queries. */
export function defaultSpaces(): SpacesState {
  const space = { ...newSpace("Notes"), queries: withDefaults([]) };
  return { spaces: [space], activeId: space.id, essentials: [] };
}

const strings = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

/** Add the default queries the space doesn't have yet. */
function withDefaults(queries: SavedQuery[]) {
  const have = new Set(queries.map(({ expression }) => expression));
  return [...queries, ...defaultQueries().filter(({ expression }) => !have.has(expression))];
}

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
  return out;
}

const savedQuerySchema = z.object({
  expression: z.string(),
  name: z.string(),
  tree: z.boolean().optional(),
  groupBy: z.string().optional(),
});

const appearanceSchema = z.enum(["auto", "light", "dark"]);

/** Saved spaces on disk; each entry is repaired field by field, not rejected. */
const savedSpacesSchema = z.object({
  spaces: z.array(z.unknown()).min(1),
  activeId: z.unknown().optional(),
  essentials: z.unknown().optional(),
});

const savedSpaceSchema = z.object({
  id: z.string(),
  name: z.unknown().optional(),
  icon: z.unknown().optional(),
  theme: z.unknown().optional(),
  appearance: z.unknown().optional(),
  customTheme: z.unknown().optional(),
  tabs: z.unknown().optional(),
  preview: z.unknown().optional(),
  pinned: z.unknown().optional(),
  queries: z.unknown().optional(),
  active: z.unknown().optional(),
});

const isSpaceIcon = (value: unknown): value is SpaceIcon =>
  spaceIcons.some((icon) => icon === value);
const isSpaceTheme = (value: unknown): value is SpaceTheme =>
  typeof value === "string" && Object.hasOwn(spaceThemes, value);

/** Read saved spaces, repairing anything malformed. */
export function loadSpaces(raw: string | null): SpacesState {
  try {
    const parsed = savedSpacesSchema.safeParse(raw ? JSON.parse(raw) : null);
    if (!parsed.success) return defaultSpaces();
    const value = parsed.data;
    const spaces: Space[] = value.spaces.flatMap((item): Space[] => {
      const entry = savedSpaceSchema.safeParse(item);
      if (!entry.success) return [];
      const saved = entry.data;
      const queries: SavedQuery[] = Array.isArray(saved.queries)
        ? saved.queries.flatMap((query) => {
            const result = savedQuerySchema.safeParse(query);
            return result.success ? [result.data] : [];
          })
        : [];
      const customTheme = parseCustomTheme(saved.customTheme);
      const appearance = appearanceSchema.safeParse(saved.appearance);
      return [
        {
          id: saved.id,
          name:
            typeof saved.name === "string" && saved.name.trim()
              ? saved.name
              : "Space",
          icon: isSpaceIcon(saved.icon) ? saved.icon : "Sparkles",
          theme: isSpaceTheme(saved.theme) ? saved.theme : "night",
          ...(appearance.success ? { appearance: appearance.data } : {}),
          ...(customTheme ? { customTheme } : {}),
          tabs: [...new Set(strings(saved.tabs))],
          preview: typeof saved.preview === "string" ? saved.preview : null,
          pinned: [...new Set(strings(saved.pinned))],
          queries,
          active: typeof saved.active === "string" ? saved.active : null,
        },
      ];
    });
    const first = spaces[0];
    if (!first) return defaultSpaces();
    const activeId = spaces.some((space) => space.id === value.activeId)
      ? String(value.activeId)
      : first.id;
    return { spaces, activeId, essentials: [...new Set(strings(value.essentials))] };
  } catch {
    return defaultSpaces();
  }
}

export function activeSpace(state: SpacesState): Space {
  return state.spaces.find((space) => space.id === state.activeId) ?? state.spaces[0]!;
}

export function updateSpace(
  state: SpacesState,
  id: string,
  change: (space: Space) => Space,
): SpacesState {
  let changed = false;
  const spaces = state.spaces.map((space) => {
    if (space.id !== id) return space;
    const next = change(space);
    if (next !== space) changed = true;
    return next;
  });
  return changed ? { ...state, spaces } : state;
}

/** The space `delta` steps from the active one, clamped (no wrap, like Zen). */
export function neighborSpace(state: SpacesState, delta: number) {
  const index = state.spaces.findIndex((space) => space.id === state.activeId);
  const next = Math.max(0, Math.min(state.spaces.length - 1, index + delta));
  return next === index ? null : state.spaces[next]!;
}

/** The open tabs of a space, preview last. */
export function spaceTabIds(space: Space) {
  return space.preview && !space.tabs.includes(space.preview)
    ? [...space.tabs, space.preview]
    : space.tabs;
}

/**
 * Show a note in a space. A single click opens it as the preview tab (which
 * the next single click replaces); `keep` keeps it open. Pinned notes and
 * kept tabs are never duplicated.
 */
export function openInSpace(space: Space, id: string | null, keep = false): Space {
  if (!id) return space.active === null ? space : { ...space, active: null };
  if (space.pinned.includes(id) || space.tabs.includes(id))
    return space.active === id ? space : { ...space, active: id };
  if (keep)
    return {
      ...space,
      tabs: [...space.tabs, id],
      preview: space.preview === id ? null : space.preview,
      active: id,
    };
  return { ...space, preview: id, active: id };
}

/** Turn the preview tab into a kept tab. */
export function keepInSpace(space: Space, id: string): Space {
  if (space.preview !== id) return space;
  return { ...space, tabs: [...space.tabs, id], preview: null };
}

/**
 * Close a tab. A pinned note stays pinned (Zen unloads it instead). Returns
 * the space and the tab to show next when the closed one was active.
 */
export function closeInSpace(space: Space, id: string): Space {
  const order = [...space.pinned, ...spaceTabIds(space)];
  const index = order.indexOf(id);
  const tabs = space.tabs.filter((tab) => tab !== id);
  const preview = space.preview === id ? null : space.preview;
  let active = space.active;
  if (active === id) {
    const rest = order.filter((tab) => tab !== id && !space.pinned.includes(tab));
    const after = order.slice(index + 1).find((tab) => rest.includes(tab));
    const before = order
      .slice(0, Math.max(0, index))
      .reverse()
      .find((tab) => rest.includes(tab));
    active = after ?? before ?? null;
  }
  return { ...space, tabs, preview, active };
}

/** Move a kept tab before or after another. */
export function moveInSpace(
  space: Space,
  id: string,
  targetId: string,
  after: boolean,
): Space {
  if (id === targetId) return space;
  const normalized =
    space.preview && (space.preview === id || space.preview === targetId)
      ? {
          ...space,
          tabs: space.tabs.includes(space.preview)
            ? space.tabs
            : [...space.tabs, space.preview],
          preview: null,
        }
      : space;
  for (const key of ["tabs", "pinned"] as const) {
    const list = normalized[key];
    if (!list.includes(id) || !list.includes(targetId)) continue;
    const next = list.filter((tab) => tab !== id);
    next.splice(next.indexOf(targetId) + Number(after), 0, id);
    return next.every((tab, index) => list[index] === tab) &&
      normalized === space
      ? space
      : { ...normalized, [key]: next };
  }
  return space;
}

/** Pin a note in a space (moving it out of the regular tabs), or unpin it. */
export function togglePinInSpace(space: Space, id: string): Space {
  if (space.pinned.includes(id))
    return {
      ...space,
      pinned: space.pinned.filter((tab) => tab !== id),
      tabs: [id, ...space.tabs.filter((tab) => tab !== id)],
    };
  return {
    ...space,
    pinned: [...space.pinned, id],
    tabs: space.tabs.filter((tab) => tab !== id),
    preview: space.preview === id ? null : space.preview,
  };
}

/** Drop ids that no longer exist from every space and the essentials. */
export function pruneSpaces(
  state: SpacesState,
  exists: (id: string) => boolean,
): SpacesState {
  let changed = false;
  const keep = (list: string[]) => {
    const next = list.filter(exists);
    if (next.length !== list.length) changed = true;
    return next.length === list.length ? list : next;
  };
  const spaces = state.spaces.map((space) => {
    const tabs = keep(space.tabs);
    const pinned = keep(space.pinned);
    const preview = space.preview && !exists(space.preview) ? null : space.preview;
    const active = space.active && !exists(space.active) ? null : space.active;
    if (preview !== space.preview || active !== space.active) changed = true;
    return tabs === space.tabs &&
      pinned === space.pinned &&
      preview === space.preview &&
      active === space.active
      ? space
      : { ...space, tabs, pinned, preview, active };
  });
  const essentials = keep(state.essentials);
  return changed ? { ...state, spaces, essentials } : state;
}
