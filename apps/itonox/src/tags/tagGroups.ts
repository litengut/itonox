import { oneNoteLevels } from "../../onenote/tags";
import type { Note } from "../notes";
import { normalizeTag } from "../tagQuery";

export type TagGroup = { id: string; name: string; members: string[] };

/** The built-in group of the tags OneNote sync puts on notes. */
export const oneNoteGroupId = "onenote";
export const oneNoteGroupName = "OneNote";

export const tagEntryId = normalizeTag;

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
