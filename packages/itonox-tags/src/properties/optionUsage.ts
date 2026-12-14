import type { Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/tags/tagQuery";
import { asList, findOption, isEmptyValue, isTagsDefinition, propertyFilterTerm } from "./edit";
import { readProperty, readTags } from "./model";
import type { PropertyDefinition, PropertyOption, PropertyValue } from "./types";

/** Notes using each option of a select or multi-select, by option ID. */
export function optionUsageCounts(
  def: PropertyDefinition,
  notes: readonly Note[],
  read: (note: Note, def: PropertyDefinition) => PropertyValue | undefined = readProperty,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    const used = new Set<string>();
    for (const item of asList(read(note, def))) {
      if (isEmptyValue(item)) continue;
      const option = findOption(def, item);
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

/** The All notes filter that lists notes with an option. */
export function optionFilter(def: PropertyDefinition, option: PropertyOption): string {
  return isTagsDefinition(def) ? tagFilter(option.name) : propertyFilterTerm(def.key, option.name);
}

/** Why an option can't be deleted yet, or null when nothing uses it. */
export function optionInUse(name: string, count: number): string | null {
  return count > 0
    ? `“${name}” is still used by ${noteCountLabel(
        count,
      )}. Remove it from those notes first; Show notes lists them.`
    : null;
}
