/**
 * Tree decorators: how a synced source (a notebook service) shows up in
 * saved-query trees. It places its notes by their own path (notebook >
 * section), names and icons those folders, accepts notes dropped on them,
 * adds menu items, and orders its pages.
 */
import type { Note } from "@itonox/core/notes";
import type { IconNode } from "@itonox/ui/Icon";

export type TreeAction = {
  id: string;
  label: string;
  icon: IconNode;
  shortcut?: "c" | "x" | "v" | "d";
  run: () => void;
};

/** How a tag tree branch looks and what it does. */
export type BranchLook = {
  initial?: import("@itonox/core/properties").PropertyValues;
  label: string;
  icon: IconNode;
  /** Takes a note dragged onto the branch (e.g. uploads it there). */
  drop?: (noteId: string, copy?: boolean) => void;
  dropEffect?: (noteId: string) => "copy" | "move" | undefined;
  /** Replaces "New note in …", which otherwise tags a new note for the branch. */
  create?: () => void;
  /** Extra context-menu items for the branch. */
  actions?: readonly TreeAction[];
};

export type TreeDecorator = {
  id: string;
  /** The note's folders in the source, root first, keyed uniquely within the source. */
  path?: (note: Note) => (BranchLook & { key: string })[] | undefined;
  /**
   * Levels holding only notes this decorator `owns` are sorted with
   * `compare` (a sync lists pages in the source's order).
   */
  order?: {
    owns: (note: Note) => boolean;
    compare: (a: Note, b: Note) => number;
  };
  /** Context-menu items for a note. */
  noteActions?: (note: Note) => readonly TreeAction[];
  /**
   * A note was filed into the Path folder `path` of an ordinary saved query
   * (dropped on the folder or next to a note in it). A source with a folder
   * at the same path (OneNote "Notebook/Section") can add the note there too.
   */
  dropOnPath?: (noteId: string, path: readonly string[]) => void;
};
