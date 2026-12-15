import { z } from "zod";
import type { Json } from "@itonox/core/properties/types";
import { noteTab, pageTab, parseTabKey } from "../itonox-core/src/spaces/tabs";
import type { Space, SpaceLook, SpacesState, TabKey } from "../itonox-core/src/spaces/types";

/**
 * The format of spaces.json (CONCEPT §5.1 and §8): `SpacesState` version 2.
 * Today's file (no version; tabs as note ids or `itonox:` page ids, theme
 * fields on the space, `queries`) is migrated in memory by `migrateSpacesFile`.
 */

const jsonSchema: z.ZodType<Json> = z.json();
const tabKeySchema = z.string().refine((key) => parseTabKey(key) !== undefined, "not a tab key");

const lookSchema = z.object({
  theme: z.string(),
  appearance: z.enum(["auto", "light", "dark"]).optional(),
  custom: z.record(z.string(), z.number().finite()).optional(),
});

const spaceSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  icon: z.string(),
  look: lookSchema,
  tabs: z.array(tabKeySchema),
  preview: tabKeySchema.nullable(),
  pinned: z.array(tabKeySchema),
  data: z.record(z.string(), jsonSchema).optional(),
  active: tabKeySchema.nullable(),
});

export const SpacesFileV2 = z.object({
  version: z.literal(2),
  spaces: z.array(spaceSchema),
  activeId: z.string(),
  essentials: z.array(tabKeySchema),
});
export type SpacesFileV2 = z.infer<typeof SpacesFileV2>;

// Compile-time check: what the schema parses is a SpacesState.
const fileIsState: SpacesFileV2 extends SpacesState ? true : never = true;
void fileIsState;

const describe = (error: z.ZodError) => z.prettifyError(error);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Make a state valid: unique spaces, one at least, a real activeId, no duplicate tabs. */
function repair(state: SpacesState): SpacesState {
  const seen = new Set<string>();
  const spaces = state.spaces.flatMap((space): Space[] => {
    if (seen.has(space.id)) return [];
    seen.add(space.id);
    return [
      {
        ...space,
        name: space.name.trim() ? space.name : "Space",
        tabs: [...new Set(space.tabs)],
        pinned: [...new Set(space.pinned)],
      },
    ];
  });
  if (!spaces.length) spaces.push(defaultSpace());
  const activeId = spaces.some((space) => space.id === state.activeId) ? state.activeId : spaces[0]!.id;
  return { version: 2, spaces, activeId, essentials: [...new Set(state.essentials)] };
}

function defaultSpace(): Space {
  return {
    id: "default",
    name: "Space",
    icon: "Sparkles",
    look: { theme: "night" },
    tabs: [],
    preview: null,
    pinned: [],
    active: null,
  };
}

// ---------------------------------------------------------------------------
// Today's spaces.json
// ---------------------------------------------------------------------------

/** Page tabs used `itonox:`-prefixed ids on disk. */
const legacyPages: Record<string, string> = {
  "itonox:ai-activity": "ai-activity",
  "itonox:claude": "claude",
};

const toKey = (id: string): TabKey => {
  if (parseTabKey(id)) return id; // already a tab key
  return id.startsWith("itonox:") ? pageTab(legacyPages[id] ?? id.slice(7)) : noteTab(id);
};

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item !== "") : [];
const keys = (value: unknown): TabKey[] => [...new Set(strings(value).map(toKey))];
const optionalKey = (value: unknown): TabKey | null =>
  typeof value === "string" && value ? toKey(value) : null;

const legacyQuery = z.object({
  expression: z.string(),
  name: z.string(),
  tree: z.boolean().optional(),
  groupBy: z.string().optional(),
});

const legacyFile = z.object({
  spaces: z.array(z.unknown()).catch([]),
  activeId: z.unknown().optional(),
  essentials: z.unknown().optional(),
});

const legacySpace = z.object({
  id: z.string().min(1),
  name: z.unknown().optional(),
  icon: z.unknown().optional(),
  theme: z.unknown().optional(),
  appearance: z.enum(["auto", "light", "dark"]).optional().catch(undefined),
  customTheme: z.record(z.string(), z.number().finite()).optional().catch(undefined),
  tabs: z.unknown().optional(),
  preview: z.unknown().optional(),
  pinned: z.unknown().optional(),
  queries: z.unknown().optional(),
  active: z.unknown().optional(),
});

function fromLegacy(raw: Record<string, unknown>): SpacesState {
  const file = legacyFile.parse(raw);
  const spaces = file.spaces.flatMap((item): Space[] => {
    const parsed = legacySpace.safeParse(item);
    if (!parsed.success) return [];
    const entry = parsed.data;
    const look: SpaceLook = {
      theme: typeof entry.theme === "string" && entry.theme ? entry.theme : "night",
      ...(entry.appearance ? { appearance: entry.appearance } : {}),
      ...(entry.customTheme ? { custom: entry.customTheme } : {}),
    };
    const queries = Array.isArray(entry.queries)
      ? entry.queries.flatMap((query) => {
          const result = legacyQuery.safeParse(query);
          return result.success ? [result.data] : [];
        })
      : [];
    return [
      {
        id: entry.id,
        name: typeof entry.name === "string" ? entry.name : "",
        icon: typeof entry.icon === "string" && entry.icon ? entry.icon : "Sparkles",
        look,
        tabs: keys(entry.tabs),
        preview: optionalKey(entry.preview),
        pinned: keys(entry.pinned),
        active: optionalKey(entry.active),
        ...(queries.length
          ? { data: { query: { folders: queries.map((query, index) => ({ id: `q${index + 1}`, ...query })) } } }
          : {}),
      },
    ];
  });
  return repair({
    version: 2,
    spaces,
    activeId: typeof file.activeId === "string" ? file.activeId : "",
    essentials: keys(file.essentials),
  });
}

/**
 * Read spaces.json: version 2 as is (validated, then repaired), or today's
 * shape migrated. Throws when the file is not an object or v2 is invalid.
 */
export function migrateSpacesFile(raw: unknown): { state: SpacesState; migrated: boolean } {
  if (!isRecord(raw)) throw new Error("spaces.json is not an object.");
  if (raw.version === undefined) return { state: fromLegacy(raw), migrated: true };
  if (raw.version !== 2) throw new Error(`spaces.json has an unsupported version ${String(raw.version)}.`);
  const parsed = SpacesFileV2.safeParse(raw);
  if (!parsed.success) throw new Error(`spaces.json is invalid: ${describe(parsed.error)}`);
  return { state: repair(parsed.data), migrated: false };
}

/** The v2 object to write. */
export function spacesToFile(state: SpacesState): SpacesFileV2 {
  const parsed = SpacesFileV2.safeParse(state);
  if (!parsed.success) throw new Error(`Spaces cannot be written: ${describe(parsed.error)}`);
  return parsed.data;
}
