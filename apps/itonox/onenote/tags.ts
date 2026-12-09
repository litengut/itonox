import type { OneNoteLink } from "./types";

export function slugSegment(value: string): string {
  return value.trim().toLowerCase().replace(/\//g, "-").replace(/\s+/g, "-");
}

/**
 * Build the built-in OneNote tags for a section: one flat tag per level, e.g.
 * `["onenote", "<notebook>", "<group>", "<section>"]`.
 */
export function oneNoteTags(
  notebookName: string,
  groupPath: string[],
  sectionName: string,
): string[] {
  return [
    ...new Set(
      ["onenote", notebookName, ...groupPath, sectionName]
        .map(slugSegment)
        .filter(Boolean),
    ),
  ];
}

export type OneNoteLevel = {
  kind: "notebook" | "group" | "section";
  name: string;
};

/**
 * Map the flat tags of a synced page back to the OneNote location they came
 * from, so a tag tree can show "26 Mathe LK" instead of "26-mathe-lk".
 */
export function oneNoteLevels(link: OneNoteLink): Map<string, OneNoteLevel> {
  const names = [
    link.notebookName,
    ...(link.groupPath ?? []),
    link.sectionName,
  ];
  const levels = new Map<string, OneNoteLevel>();
  names.forEach((name, index) => {
    const tag = slugSegment(name);
    if (!tag || levels.has(tag)) return;
    levels.set(tag, {
      name,
      kind:
        index === 0
          ? "notebook"
          : index === names.length - 1
          ? "section"
          : "group",
    });
  });
  return levels;
}
