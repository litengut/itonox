import { aiFingerprintKey, aiSuggestedKey, type Note } from "@itonox/notes";
import {
  defaultTagColor,
  loadTagColor,
  loadTagIcon,
  type TagColor,
  type TagIcon,
} from "@itonox/properties/sidebarModel";
import { builtIns, propertyKey, readTags, withProperty, withTags } from "./model";
import type { PropertyDefinition } from "./types";

/** The sidebar's saved tag looks, before they moved onto the tags property's options. */
export type Category = { tag: string; color: TagColor; icon: TagIcon };

export function parseCategories(categories: unknown): Category[] {
  if (!Array.isArray(categories)) return [];
  return categories.flatMap((entry) => {
    if (typeof entry === "string")
      return { tag: entry, color: defaultTagColor(entry), icon: "Tag" as const };
    // Older versions also stored automatic filter chips; those are not tags.
    if (typeof entry?.tag !== "string" || entry.automatic) return [];
    return {
      tag: entry.tag,
      color: loadTagColor(entry.color) ?? defaultTagColor(entry.tag),
      icon: loadTagIcon(entry.icon),
    };
  });
}

/**
 * The one-time move of saved categories onto the tags property: each becomes an
 * option keyed by the tag name with its color and icon. Saved tag groups, parents
 * and folder flags are dropped.
 */
export function categoriesToTagOptions(
  definitions: PropertyDefinition[],
  categories: Category[],
): PropertyDefinition[] {
  if (!categories.length) return definitions;
  return definitions.map((def) => {
    if (def.id !== "tags") return def;
    const options = [...(def.options ?? [])];
    for (const { tag, color, icon } of categories) {
      const index = options.findIndex((o) => o.name.toLowerCase() === tag.toLowerCase());
      if (index < 0) options.push({ id: tag, name: tag, color, icon });
      else options[index] = { ...options[index]!, color, icon };
    }
    return { ...def, options };
  });
}

/** The AI index as notes stored it before it became properties. */
type LegacyAI = {
  fingerprint: string;
  terms?: string;
  summary?: string;
  description?: string;
  tags?: string[];
};
export type LegacyNote = Note & { ai?: LegacyAI };

/**
 * The one-time move of a note's `ai` blob onto properties (summary, description,
 * terms and the hidden index keys). Notes whose index predates descriptions
 * stay unindexed, so they are indexed again.
 */
export function aiToProperties(note: LegacyNote): LegacyNote {
  if (!note.ai) return note;
  const { ai, ...rest } = note;
  const values: Record<string, string | string[]> = {
    summary: ai.summary ?? "",
    description: ai.description ?? "",
    terms: ai.terms ?? "",
  };
  const properties = { ...rest.properties };
  for (const [key, value] of Object.entries(values))
    if (value && properties[key] === undefined) properties[key] = value;
  if (ai.description !== undefined) properties[aiFingerprintKey] = ai.fingerprint;
  if (ai.tags?.length) properties[aiSuggestedKey] = ai.tags;
  return { ...rest, properties };
}

/**
 * The one-time move of the magic tags `template` and `view-mode` onto the
 * built-in `template` and `read-only` properties.
 */
const tagProperties = new Map([
  ["template", "template"],
  ["view-mode", "read-only"],
]);
export function tagsToProperties<T extends Note>(note: T): T {
  const tags = readTags(note);
  const moved = tags.filter((tag) => tagProperties.has(tag.toLowerCase()));
  if (!moved.length) return note;
  let next: Note = note;
  for (const tag of moved) next = withProperty(next, tagProperties.get(tag.toLowerCase())!, true);
  return withTags(next, tags.filter((tag) => !moved.includes(tag))) as T;
}

/**
 * Custom properties saved before a built-in with the same key existed (a
 * user's own "Path" or "Summary"). One of the same type merges into the
 * built-in: `moves` maps its ID to the built-in's, for moving note values.
 * Any other is renamed so its values stay reachable under a key of its own.
 */
export function adoptShadowedBuiltIns(definitions: PropertyDefinition[]): {
  definitions: PropertyDefinition[];
  moves: Map<string, string>;
  changed: boolean;
} {
  let changed = false;
  const moves = new Map<string, string>();
  const builtInIds = new Set(builtIns.map((def) => def.id));
  const taken = new Set(definitions.flatMap((def) => [def.key, propertyKey(def.name)]));
  const next = definitions.flatMap((def) => {
    if (builtInIds.has(def.id)) return [def];
    const shadowed = builtIns.find(
      (item) => item.key === def.key || item.key === propertyKey(def.name),
    );
    if (!shadowed) return [def];
    changed = true;
    if (shadowed.type === def.type && shadowed.itemType === def.itemType) {
      moves.set(def.id, shadowed.id);
      return [];
    }
    let name = `${def.name} custom`;
    for (let n = 2; taken.has(propertyKey(name)); n++) name = `${def.name} custom ${n}`;
    taken.add(propertyKey(name));
    return [{ ...def, name, key: propertyKey(name) }];
  });
  return { definitions: changed ? next : definitions, moves, changed };
}

/** A note with the values of merged custom properties moved to their built-ins. */
export function moveShadowedValues<T extends Note>(note: T, moves: Map<string, string>): T {
  const properties = note.properties;
  if (!properties || !Object.keys(properties).some((id) => moves.has(id))) return note;
  const next = { ...properties };
  for (const [from, to] of moves) {
    if (!(from in next)) continue;
    if (next[to] === undefined) next[to] = next[from]!;
    delete next[from];
  }
  return { ...note, properties: next };
}
