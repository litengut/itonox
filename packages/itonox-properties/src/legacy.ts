import { aiFingerprintKey, aiSuggestedKey, type Note } from "@itonox/notes";
import {
  defaultTagColor,
  loadTagColor,
  loadTagIcon,
  type TagColor,
  type TagIcon,
} from "@itonox/properties/sidebarModel";
import { isChoice, readTags, withTags } from "./model";
import type { PropertyDefinition, PropertyOption, PropertyValues } from "./types";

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

/** Categories of a library that predates properties.json. */
export function loadSavedCategories(): Category[] {
  try {
    return parseCategories(JSON.parse(localStorage.getItem("itonox-sidebar-categories") ?? "[]"));
  } catch {
    return [];
  }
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
export type LegacyNote = Note & { tags?: string[]; ai?: LegacyAI };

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

// Old sync wrote a root marker and a slug per level. Require the marker so
// ordinary user tags matching a section survive subsequent library loads.
export function removeLegacyOneNoteTags(note: LegacyNote): LegacyNote {
  const link = note.oneNote;
  if (!link) return note;
  const tags = readTags(note);
  const old = note.tags ?? [];
  const all = [...tags, ...old].map((tag) => tag.toLowerCase());
  const managed = new Set<string>();
  if (all.includes("onenote")) {
    managed.add("onenote");
    for (const name of [link.notebookName, ...(link.groupPath ?? []), link.sectionName])
      if (name) managed.add(name.trim().toLowerCase().replace(/\//g, "-").replace(/\s+/g, "-"));
  }
  if (link.conflictOf) managed.add("onenote-conflict");
  const keep = (tag: string) => !managed.has(tag.toLowerCase());
  if (all.every(keep)) return note;
  const next = withTags(note, tags.filter(keep));
  return note.tags ? { ...next, tags: old.filter(keep) } : next;
}

// Only the legacy inputs use colon syntax. Typed values never go through parseTags.
export function legacyAdapter(
  initial: PropertyDefinition[],
  categories: Category[] = [],
  settings?: unknown,
) {
  const definitions = new Map(initial.map((def) => [def.id, def]));
  const byKey = new Map(initial.map((def) => [def.key, def]));
  const looks = new Map(categories.map((item) => [item.tag.toLowerCase(), item]));
  const optionMaps = new Map<string, Map<string, PropertyOption>>();
  function choice(key: string) {
    const existing = byKey.get(key);
    if (existing) return !existing.builtIn && isChoice(existing) ? existing : undefined;
    const def: PropertyDefinition = {
      id: "data:" + key,
      key,
      name: key.charAt(0).toUpperCase() + key.slice(1),
      type: "multi-select",
      options: [],
      showOnCard: true,
      hideWhenEmpty: true,
    };
    definitions.set(def.id, def);
    byKey.set(key, def);
    return def;
  }
  function resolve(tag: string) {
    const colon = tag.indexOf(":");
    if (colon < 1 || colon === tag.length - 1) return;
    const parts = { key: tag.slice(0, colon).toLowerCase(), value: tag.slice(colon + 1) };
    let def = choice(parts.key);
    if (!def) return;
    let options = optionMaps.get(parts.key);
    if (!options) {
      options = new Map(def.options?.map((o) => [o.name.toLowerCase(), o]));
      optionMaps.set(parts.key, options);
    }
    const name = parts.value.toLowerCase();
    let option = options.get(name);
    if (!option) {
      const look = looks.get(tag.toLowerCase());
      let id = "value:" + name;
      if (def.options?.some((o) => o.id === id)) id = crypto.randomUUID();
      option = { id, name: parts.value, color: look?.color, icon: look?.icon };
      options.set(name, option);
      def = { ...def, options: [...(def.options ?? []), option] };
      definitions.set(def.id, def);
      byKey.set(parts.key, def);
    }
    return { def, option };
  }
  function importTags(note: LegacyNote, upgradeCatalog = false): Note {
    const { tags, ...fields } = note;
    const existing = readTags(note);
    if (!tags && !(upgradeCatalog && existing.some(tag => tag.includes(":")))) return note;
    const properties: PropertyValues = { ...note.properties };
    const plain = upgradeCatalog ? [] : [...existing];
    const inputs = upgradeCatalog ? [...existing, ...(tags ?? [])] : tags ?? [];
    for (const tag of new Set(inputs)) {
      const match = resolve(tag);
      if (!match) {
        plain.push(tag);
        continue;
      }
      const { def, option } = match;
      const previous = properties[def.id];
      if (def.type === "select") {
        if (previous === undefined) properties[def.id] = option.id;
        else if (previous !== option.id) plain.push(tag);
      } else {
        const ids = Array.isArray(previous) ? [...previous] : [];
        if (!ids.includes(option.id)) ids.push(option.id);
        properties[def.id] = ids;
      }
    }
    if (!tags && plain.length === existing.length) return note;
    if (plain.length) properties.tags = plain;
    else delete properties.tags;
    return { ...fields, properties };
  }
  return {
    importTags,
    importSettings() {
      if (Array.isArray(settings))
        for (const item of settings)
          if (typeof item?.key === "string" && item.key.trim()) choice(item.key.trim().toLowerCase());
      for (const category of categories) resolve(category.tag);
    },
    definitions: () => [...definitions.values()],
  };
}


// Older catalogs also listed choice options as sidebar tags. Keep any literal
// tags with the same spelling.
export function plainCategories(categories: Category[], definitions: PropertyDefinition[], notes: Note[]) {
  const projected = new Set<string>();
  for (const def of definitions)
    if (!def.builtIn && isChoice(def))
      for (const option of def.options ?? [])
        projected.add((def.key + ":" + option.name).toLowerCase());
  for (const note of notes)
    for (const tag of readTags(note)) projected.delete(tag.toLowerCase());
  return categories.filter(item => !projected.has(item.tag.toLowerCase()));
}
