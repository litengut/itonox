import { noteCreationDate } from "@itonox/notes";
import type { TreeDecorator } from "@itonox/sidebar/treeDecorators";
import type { IconNode } from "@itonox/ui/Icon";
import { BookOpen, Bookmark, Folder } from "lucide";
import { sectionOf, type OneNoteActions } from "./actions";
import { levelTarget, pageTarget } from "./links";
import { oneNoteLevels } from "./tags";

const levelIcons = {
  notebook: BookOpen,
  group: Folder,
  section: Bookmark,
} satisfies Record<string, IconNode>;

/**
 * OneNote in saved-query trees: branches for synced notebooks, section groups
 * and sections take their OneNote names and icons, sections accept dropped
 * notes (uploading them) and new notes, and pages are listed oldest first,
 * like in OneNote itself.
 */
export function oneNoteTreeDecorator(actions: OneNoteActions): TreeDecorator {
  return {
    id: "onenote",
    home: (note) => (note.oneNote ? [...oneNoteLevels(note.oneNote).keys()].at(-1) : undefined),
    order: {
      owns: (note) => !!note.oneNote,
      compare: (a, b) => noteCreationDate(a).localeCompare(noteCreationDate(b)),
    },
    branch(tag, note) {
      const link = note.oneNote;
      const level = link && oneNoteLevels(link).get(tag);
      if (!link || !level) return undefined;
      const target = levelTarget(link, tag);
      const section = level.kind === "section" ? sectionOf(note) : undefined;
      return {
        label: level.name,
        icon: levelIcons[level.kind],
        ...(section && {
          drop: (noteId: string) => void actions.upload(noteId, section),
          create: () => actions.create(section),
        }),
        actions: target
          ? [
              {
                id: "open-in-onenote",
                label: "Open in OneNote",
                icon: BookOpen,
                run: () => void actions.open(target),
              },
            ]
          : [],
      };
    },
    noteActions: (note) =>
      note.oneNote
        ? [
            {
              id: "open-in-onenote",
              label: "Open in OneNote",
              icon: BookOpen,
              run: () => void actions.open(pageTarget(note.oneNote!, note.title)),
            },
          ]
        : [],
  };
}
