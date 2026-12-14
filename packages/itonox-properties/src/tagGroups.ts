import { normalizeTag } from "@itonox/properties/tagQuery";

/** A named group of normalized tags in settings. */
export type TagGroup = { id: string; name: string; members: string[] };

export const tagEntryId = normalizeTag;

export function parseTagGroups(value: unknown): TagGroup[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((entry) => {
    if (typeof entry?.id !== "string" || typeof entry.name !== "string") return [];
    const name = entry.name.trim();
    if (!name || seen.has(entry.id)) return [];
    seen.add(entry.id);
    const members: string[] = Array.isArray(entry.members)
      ? entry.members.filter((item: unknown) => typeof item === "string")
      : [];
    return { id: entry.id, name, members: [...new Set(members)] };
  });
}

/** The user group a tag entry is listed under, if any. */
export function tagGroupOf(entryId: string, groups: readonly TagGroup[]): string | null {
  return groups.find(({ members }) => members.includes(entryId))?.id ?? null;
}
