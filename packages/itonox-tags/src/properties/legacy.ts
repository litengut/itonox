import { oneNoteLevels } from "@itonox/ext-onenote/tags";
import type { Note } from "@itonox/notes";
import type { Category } from "@itonox/tags/sidebarModel";
import { isChoice, readTags } from "./model";
import type { PropertyDefinition, PropertyOption, PropertyValues } from "./types";

export type LegacyNote = Note & { tags?: string[] };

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
    const levels = note.oneNote && oneNoteLevels(note.oneNote);
    for (const tag of new Set(inputs)) {
      const match = levels?.has(tag.toLowerCase()) ? undefined : resolve(tag);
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
      for (const category of categories) if (!category.automatic) resolve(category.tag);
    },
    definitions: () => [...definitions.values()],
  };
}


// Older catalogs also listed choice options as sidebar tags. Keep any literal
// tags with the same spelling, including OneNote section names.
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
