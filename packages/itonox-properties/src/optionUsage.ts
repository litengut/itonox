import { optionsOf, type Property, type PropertyCatalog, type PropertyOption } from "@itonox/core/properties";
import { readTags } from "@itonox/query/tags";
import type { Note } from "@itonox/core/notes";
import { asList, isEmptyValue } from "@itonox/property-types/scalars";
import { findOption } from "@itonox/property-types/choice";

const normalizeTag = (tag: string) => tag.toLowerCase();

/** Notes using each option of a select or multi-select, by option ID. */
export function optionUsageCounts(
  catalog: PropertyCatalog,
  property: Property,
  notes: readonly Note[],
): Map<string, number> {
  const counts = new Map<string, number>();
  const options = optionsOf(property.type);
  for (const note of notes) {
    const used = new Set<string>();
    for (const item of asList(catalog.read(note, property.id))) {
      if (isEmptyValue(item)) continue;
      const option = findOption({ options, open: property.id === "tags" }, item);
      if (option) used.add(option.id);
    }
    for (const id of used) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/** Notes using each tag, keyed by the normalized tag. */
export function tagUsageCounts(notes: readonly Note[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of notes)
    for (const tag of new Set(readTags(note).map(normalizeTag)))
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return counts;
}

export function noteCountLabel(count: number) {
  return `${count} ${count === 1 ? "note" : "notes"}`;
}

/** The All notes filter that lists notes with a tag. */
export const tagFilter = (tag: string) => `#${tag}`;

/** Escape values that would otherwise be interpreted as query operators. */
export function propertyEquality(key: string, value: string) {
  const literal = /^(?:[=<>]|!=|empty$)/i.test(value) ? "=" + value : value;
  return `${key}:${literal}`;
}

/** A `key:value` filter term, quoted when it holds spaces. */
export function propertyFilterTerm(key: string, value: string): string {
  const term = propertyEquality(key, value);
  return /\s|"/.test(term) ? JSON.stringify(term) : term;
}

/** The All notes filter that lists notes with an option. */
export function optionFilter(property: Property, option: PropertyOption): string {
  return property.id === "tags" ? tagFilter(option.name) : propertyFilterTerm(property.key, option.name);
}
