import type { Json } from "../properties/types";
import { noteTab, pageTab, parseTabKey } from "./tabs";
import type { Space, SpaceLook, SpacesState, TabKey } from "./types";

/** Page tabs used `itonox:`-prefixed ids on disk. */
const legacyPages: Record<string, string> = {
  "itonox:ai-activity": "ai-activity",
  "itonox:claude": "claude",
};
const legacyPageIds = Object.fromEntries(
  Object.entries(legacyPages).map(([legacy, id]) => [id, legacy]),
);

const toKey = (id: string): TabKey =>
  id.startsWith("itonox:") ? pageTab(legacyPages[id] ?? id.slice(7)) : noteTab(id);

const fromKey = (key: TabKey): string => {
  const ref = parseTabKey(key);
  if (!ref) return key;
  return ref.type === "note" ? ref.id : (legacyPageIds[ref.id] ?? `itonox:${ref.id}`);
};

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
const keys = (value: unknown): TabKey[] => [...new Set(strings(value).map(toKey))];

/** Today's spaces.json (a parsed object) → SpacesState v2. */
export function spacesFromLegacy(raw: unknown): SpacesState {
  const value = (raw ?? {}) as Record<string, any>;
  const spaces: Space[] = (Array.isArray(value.spaces) ? value.spaces : []).flatMap(
    (entry: any): Space[] => {
      if (!entry || typeof entry.id !== "string") return [];
      const look: SpaceLook = {
        theme: typeof entry.theme === "string" ? entry.theme : "night",
        ...(entry.appearance === "auto" ||
        entry.appearance === "light" ||
        entry.appearance === "dark"
          ? { appearance: entry.appearance }
          : {}),
        ...(entry.customTheme && typeof entry.customTheme === "object"
          ? { custom: entry.customTheme as Record<string, number> }
          : {}),
      };
      const queries: any[] = Array.isArray(entry.queries) ? entry.queries : [];
      const space: Space = {
        id: entry.id,
        name: typeof entry.name === "string" && entry.name.trim() ? entry.name : "Space",
        icon: typeof entry.icon === "string" ? entry.icon : "Sparkles",
        look,
        tabs: keys(entry.tabs),
        preview: typeof entry.preview === "string" ? toKey(entry.preview) : null,
        pinned: keys(entry.pinned),
        active: typeof entry.active === "string" ? toKey(entry.active) : null,
      };
      if (queries.length) {
        const folders = queries.map(({ id, name, expression, layout, ...rest }) => ({
          ...rest,
          id,
          name,
          expression,
          layout,
        })) as Json;
        (space as any).data = { query: { folders } };
      }
      return [space];
    },
  );
  const activeId = spaces.some((space) => space.id === value.activeId)
    ? (value.activeId as string)
    : (spaces[0]?.id ?? "");
  return { version: 2, spaces, activeId, essentials: keys(value.essentials) };
}

/** SpacesState v2 → today's spaces.json shape (the disk format is unchanged). */
export function spacesToLegacy(state: SpacesState): Record<string, unknown> {
  return {
    spaces: state.spaces.map((space) => {
      const folders = (space.data as any)?.query?.folders;
      return {
        id: space.id,
        name: space.name,
        icon: space.icon,
        theme: space.look.theme,
        ...(space.look.appearance ? { appearance: space.look.appearance } : {}),
        ...(space.look.custom ? { customTheme: space.look.custom } : {}),
        tabs: space.tabs.map(fromKey),
        preview: space.preview ? fromKey(space.preview) : null,
        pinned: space.pinned.map(fromKey),
        queries: Array.isArray(folders) ? folders : [],
        active: space.active ? fromKey(space.active) : null,
      };
    }),
    activeId: state.activeId,
    essentials: state.essentials.map(fromKey),
  };
}
