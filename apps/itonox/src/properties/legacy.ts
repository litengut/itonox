import { oneNoteLevels } from "../../onenote/tags";
import type { Note } from "../notes";
import type { Category } from "../sidebarModel";
import { splitDataTag, type DataTagSetting } from "../tags/dataTags";
import { isChoice, projectTags } from "./model";
import type { PropertyDefinition, PropertyOption, PropertyValues } from "./types";

// Only the legacy inputs use colon syntax. Typed values never go through parseTags.
export function legacyAdapter(
  initial: PropertyDefinition[],
  categories: Category[] = [],
  settings: DataTagSetting[] = [],
) {
  const definitions = new Map(initial.map((def) => [def.id, def]));
  const byKey = new Map(initial.map((def) => [def.key, def]));
  const looks = new Map(categories.map((item) => [item.tag.toLowerCase(), item]));
  const defaults = new Map(settings.map((setting) => [setting.key, setting]));
  const optionMaps = new Map<string, Map<string, PropertyOption>>();
  let changed = false;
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
      ...defaults.get(key),
    };
    definitions.set(def.id, def);
    byKey.set(key, def);
    changed = true;
    return def;
  }
  function resolve(tag: string) {
    const parts = splitDataTag(tag);
    if (!parts) return;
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
      changed = true;
    }
    return { def, option };
  }
  function importTags(note: Note): Note {
    const properties: PropertyValues = { ...note.properties };
    const plain: string[] = [];
    const levels = note.oneNote && oneNoteLevels(note.oneNote);
    const touched = new Set<string>();
    for (const tag of note.tags ?? []) {
      const match = levels?.has(tag.toLowerCase()) ? undefined : resolve(tag);
      if (!match) {
        plain.push(tag);
        continue;
      }
      const { def, option } = match;
      if (def.type === "select") properties[def.id] = option.id;
      else {
        const previous = touched.has(def.id) ? properties[def.id] : [];
        const ids = Array.isArray(previous) ? previous : [];
        if (!ids.includes(option.id)) ids.push(option.id);
        properties[def.id] = ids;
      }
      touched.add(def.id);
    }
    for (const def of definitions.values()) {
      if (def.builtIn || !isChoice(def) || touched.has(def.id)) continue;
      // Preserve unknown option ids from a library merged on a different device.
      const current = properties[def.id];
      if (current === undefined) continue;
      const ids = Array.isArray(current) ? current : [current];
      if (ids.every((id) => def.options?.some((item) => item.id === id)))
        delete properties[def.id];
    }
    properties.tags = plain;
    return projectTags({ ...note, properties }, [...definitions.values()]);
  }
  return {
    importTags,
    importSettings() {
      for (const item of settings) choice(item.key);
      for (const category of categories) if (!category.automatic) resolve(category.tag);
    },
    definitions: () => (changed ? [...definitions.values()] : initial),
  };
}
