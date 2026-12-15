import { z } from "zod";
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

const jsonSchema: z.ZodType<Json> = z.lazy(() =>
  z.union([
    z.null(),
    z.string(),
    z.number(),
    z.boolean(),
    z.array(jsonSchema),
    z.record(z.string(), jsonSchema),
  ]),
);

const dataRecordSchema = z.record(z.string(), jsonSchema);
const spaceDataSchema = z.custom<NonNullable<Space["data"]>>(
  (value) => dataRecordSchema.safeParse(value).success,
);

/** The saved-query folders in a space's data, if any. */
const legacyFolders = (data: object | undefined): unknown =>
  data && "query" in data && typeof data.query === "object" && data.query && "folders" in data.query
    ? data.query.folders
    : undefined;

const legacyFile = z.object({
  spaces: z.array(z.unknown()).catch([]),
  activeId: z.unknown(),
  essentials: z.unknown(),
});

const legacySpace = z.object({
  id: z.string(),
  name: z.unknown(),
  icon: z.unknown(),
  theme: z.unknown(),
  appearance: z.enum(["auto", "light", "dark"]).optional().catch(undefined),
  customTheme: z.record(z.string(), z.number()).optional().catch(undefined),
  tabs: z.unknown(),
  preview: z.unknown(),
  pinned: z.unknown(),
  queries: z.array(z.record(z.string(), jsonSchema)).catch([]),
  active: z.unknown(),
});

/** Today's spaces.json (a parsed object) → SpacesState v2. */
export function spacesFromLegacy(raw: unknown): SpacesState {
  const value = legacyFile.safeParse(raw ?? {});
  const file = value.success ? value.data : { spaces: [], activeId: undefined, essentials: undefined };
  const spaces: Space[] = file.spaces.flatMap((item): Space[] => {
    const parsed = legacySpace.safeParse(item);
    if (!parsed.success) return [];
    const entry = parsed.data;
    const look: SpaceLook = {
      theme: typeof entry.theme === "string" ? entry.theme : "night",
      ...(entry.appearance ? { appearance: entry.appearance } : {}),
      ...(entry.customTheme ? { custom: entry.customTheme } : {}),
    };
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
    if (entry.queries.length) {
      space.data = spaceDataSchema.parse({ query: { folders: entry.queries } });
    }
    return [space];
  });
  const activeId = spaces.find((space) => space.id === file.activeId)?.id ?? spaces[0]?.id ?? "";
  return { version: 2, spaces, activeId, essentials: keys(file.essentials) };
}

/** SpacesState v2 → today's spaces.json shape (the disk format is unchanged). */
export function spacesToLegacy(state: SpacesState): Record<string, unknown> {
  return {
    spaces: state.spaces.map((space) => {
      const folders = legacyFolders(space.data);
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
