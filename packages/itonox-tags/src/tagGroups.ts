import { createRegistry } from "@itonox/core/extensions";
import type { Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/tags/tagQuery";
import type { IconNode } from "@itonox/ui/Icon";
import { splitDataTag } from "./dataTags";

/**
 * A named group of tags in Tags settings. Members are entry ids: a plain
 * tag (normalized), or `data:<name>` for every value of a data tag.
 */
export type TagGroup = { id: string; name: string; members: string[] };

/**
 * Tags an extension puts on notes and manages itself (a sync's location
 * tags). They get their own group in Tags settings, and the agent may put
 * them only on notes the extension `owns`.
 */
export type ManagedTagGroup = {
  /** Also the group's id in Tags settings; user groups can't use it. */
  id: string;
  name: string;
  icon: IconNode;
  /** The managed tags (normalized) among `notes`. */
  tags: (notes: readonly Note[]) => ReadonlySet<string>;
  /** Tags starting with one of these (normalized) are managed too. */
  prefixes?: readonly string[];
  /** Notes whose managed tags the extension keeps; default none. */
  owns?: (note: Note) => boolean;
  /** Tags hidden on note cards until the user changes that setting. */
  hiddenOnCards?: readonly string[];
};
const managedTagGroupRegistry = createRegistry<ManagedTagGroup>();
export const managedTagGroups = managedTagGroupRegistry.items;
export const registerTagGroup = managedTagGroupRegistry.register;

/** The managed tags of every registered group, for one set of notes. */
export type ManagedTags = {
  groups: readonly ManagedTagGroup[];
  sets: ReadonlyMap<string, ReadonlySet<string>>;
};

export function managedTags(
  notes: readonly Note[],
  groups: readonly ManagedTagGroup[] = managedTagGroups(),
): ManagedTags {
  return { groups, sets: new Map(groups.map((group) => [group.id, group.tags(notes)])) };
}

/** The group managing `tag` (exactly, or by prefix), if any. */
export function managingGroup(tag: string, managed: ManagedTags) {
  const lower = normalizeTag(tag);
  return managed.groups.find(
    (group) =>
      managed.sets.get(group.id)?.has(lower) ||
      group.prefixes?.some((prefix) => lower.startsWith(prefix)),
  );
}

/**
 * Drop managed tags from `tags`, except those of groups that own `note`
 * (a new note owns none).
 */
export function stripManagedTags(
  tags: readonly string[],
  managed: ManagedTags,
  note?: Note,
) {
  return tags.filter((tag) => {
    const group = managingGroup(tag, managed);
    return !group || (!!note && !!group.owns?.(note));
  });
}

/** True for a tag nothing manages: a plain topic tag. */
export function isPlainTag(tag: string, managed: ManagedTags) {
  return !managingGroup(tag, managed);
}

/** The id a tag is grouped by: its data tag name, or the tag itself. */
export function tagEntryId(tag: string) {
  const key = splitDataTag(tag)?.key;
  return key ? `data:${key}` : normalizeTag(tag);
}

export function parseTagGroups(
  value: unknown,
  reserved: Iterable<string> = managedTagGroups().map((group) => group.id),
): TagGroup[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>(reserved);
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

/**
 * The group a tag entry is listed under: a group the user put it in, else
 * the managed group whose tags include it, else none.
 */
export function tagGroupOf(
  entryId: string,
  groups: readonly TagGroup[],
  managed: ManagedTags,
): string | null {
  const group = groups.find(({ members }) => members.includes(entryId));
  if (group) return group.id;
  return managed.groups.find((item) => managed.sets.get(item.id)?.has(entryId))?.id ?? null;
}
