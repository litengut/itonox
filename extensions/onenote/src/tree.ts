import { isKind, noteCreationDate, noteTitle } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import type { TreeDecorator } from "@itonox/query/treeDecorators";
import type { IconNode } from "@itonox/ui/Icon";
import { BookOpen, Bookmark, Folder } from "lucide";
import { sectionOf, type OneNoteActions } from "./actions";
import { levelTarget, oneNotePath, pageTarget } from "./links";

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
    order: {
      owns: (note) => !!prop(note, "onenote:link"),
      compare: (a, b) => noteCreationDate(a).localeCompare(noteCreationDate(b)),
    },
    path(note) {
      const link = prop(note, "onenote:link");
      if (!link || isKind(note, "interactive")) return;
      const names = oneNotePath(link);
      return names.map((label, depth) => {
        const kind = depth === 0 ? "notebook" : depth === names.length - 1 ? "section" : "group";
        const target = levelTarget(link, depth);
        const section = kind === "section" ? sectionOf(note) : undefined;
        return {
          key: JSON.stringify([target.siteUrl, kind, target.path]),
          label,
          icon: levelIcons[kind],
          ...(section && {
            drop: (noteId: string) => void actions.upload(noteId, section),
            create: () => actions.create(section),
          }),
          actions: [{
            id: "open-in-onenote",
            label: "Open in OneNote",
            icon: BookOpen,
            run: () => void actions.open(target),
          }],
        };
      });
    },
    noteActions: (note) => {
      const link = prop(note, "onenote:link");
      return link
        ? [
            {
              id: "open-in-onenote",
              label: "Open in OneNote",
              icon: BookOpen,
              run: () => void actions.open(pageTarget(link, noteTitle(note))),
            },
          ]
        : [];
    },
  };
}
