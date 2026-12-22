import type { SyncLink } from "@nox/core/extensions";
import { assembleNote, noteData, noteTitle, type Note } from "@nox/core/notes";
import { withProp } from "@nox/core/properties";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches the " (conflict copy)" suffix, or a source's own (" (OneNote conflict)"). */
export function copySuffix(links: readonly SyncLink[]): RegExp {
  const names = [
    "conflict copy",
    ...links.flatMap((link) => link.conflictTitleSuffixes ?? []),
  ];
  return new RegExp(`\\s*\\((?:${names.map(escape).join("|")})\\)$`, "i");
}

/** The title a conflict copy gets once it stops being a copy. */
export function resolvedTitle(copy: Note, links: readonly SyncLink[]): string {
  return noteTitle(copy).replace(copySuffix(links), "");
}

/**
 * The notes after resolving a conflict by keeping the `winner` version under
 * the original's id (or the copy itself becoming the note when `original` is
 * gone). The copy is always removed from the list.
 */
export function resolveConflict(
  notes: readonly Note[],
  copy: Note,
  original: Note | undefined,
  winner: "copy" | "original",
  links: readonly SyncLink[],
  now: number,
): Note[] {
  const title = resolvedTitle(copy, links);
  return notes
    .filter((n) => n.id !== copy.id)
    .map((n) => {
      if (n.id !== original?.id) return n;
      if (winner === "original") return n;
      const { conflict: _conflict, ...rest } = copy.properties;
      const properties = {
        ...rest,
        title,
        modified: now,
        ...links.reduce(
          (patch, link) => ({
            ...patch,
            ...link.keepCopy?.(copy.properties, n.properties, now),
          }),
          {},
        ),
      };
      return assembleNote(n.id, properties, noteData(copy));
    })
    .concat(
      original ? [] : [withProp(withProp(copy, "title", title), "conflict", undefined)],
    );
}

/** The notes after turning the copy into a separate note: no conflict mark, no sync links. */
export function keepBoth(
  notes: readonly Note[],
  copyId: string,
  links: readonly SyncLink[],
): Note[] {
  const suffix = copySuffix(links);
  return notes.map((n) => {
    if (n.id !== copyId) return n;
    const titled = withProp(
      withProp(n, "title", noteTitle(n).replace(suffix, " (Copy)")),
      "conflict",
      undefined,
    );
    const properties = { ...titled.properties };
    for (const link of links) delete properties[link.linkProperty];
    return { ...titled, properties };
  });
}
