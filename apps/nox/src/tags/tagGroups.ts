import { oneNoteLevels } from "@itonox/onenote-sync/tags";
import type { Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/tags/tagQuery";
import { splitDataTag } from "./dataTags";

/**
 * A named group of tags in Tags settings. Members are entry ids: a plain
 * tag (normalized), or `data:<name>` for every value of a data tag.
 */
export type TagGroup = { id: string; name: string; members: string[] };

/** The built-in group of the tags OneNote sync puts on notes. */
export const oneNoteGroupId = "onenote";
export const oneNoteGroupName = "OneNote";

/** The id a tag is grouped by: its data tag name, or the tag itself. */
export function tagEntryId(tag: string) {
  const key = splitDataTag(tag)?.key;
  return key ? `data:${key}` : normalizeTag(tag);
}

export function parseTagGroups(value: unknown): TagGroup[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>([oneNoteGroupId]);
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

/** Tags OneNote sync manages: `onenote` and each notebook, section group and section. */
export function oneNoteGroupTags(notes: readonly Note[]) {
  const tags = new Set(["onenote", "onenote-conflict"]);
  for (const note of notes)
    if (note.oneNote)
      for (const tag of oneNoteLevels(note.oneNote).keys()) tags.add(tag);
  return tags;
}

/** True for OneNote sync-managed tags (`onenote`, `onenote/...`, notebooks, groups, sections). */
export function isOneNoteSyncTag(tag: string, oneNoteTags: ReadonlySet<string>) {
  const lower = normalizeTag(tag);
  return oneNoteTags.has(lower) || lower.startsWith("onenote/");
}

/** Remove OneNote sync-managed tags from a tag list. */
export function stripOneNoteSyncTags(
  tags: readonly string[],
  oneNoteTags: ReadonlySet<string>,
) {
  return tags.filter((tag) => !isOneNoteSyncTag(tag, oneNoteTags));
}

/**
 * The group a tag entry is listed under: a group the user put it in, else
 * OneNote for synced tags, else none.
 */
export function tagGroupOf(
  entryId: string,
  groups: readonly TagGroup[],
  oneNoteTags: ReadonlySet<string>,
): string | null {
  const group = groups.find(({ members }) => members.includes(entryId));
  if (group) return group.id;
  return oneNoteTags.has(entryId) ? oneNoteGroupId : null;
}
