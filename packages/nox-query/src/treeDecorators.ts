/**
 * Tree decorators: what a synced source (a notebook service) adds to saved
 * queries: menu items for its notes, and filing notes dropped on a folder.
 */
import type { Note } from "@nox/core/notes";
import type { IconNode } from "@nox/ui/Icon";

export type TreeAction = {
  id: string;
  label: string;
  icon: IconNode;
  shortcut?: "c" | "x" | "v" | "d";
  run: () => void;
};

/** How a tag tree branch looks and what it does. */
export type BranchLook = {
  initial?: import("@nox/core/properties").PropertyValues;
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
  /** Context-menu items for a note. */
  noteActions?: (note: Note) => readonly TreeAction[];
  /**
   * A note was filed into the Path folder `path` of an ordinary saved query
   * (dropped on the folder or next to a note in it). A source with a folder
   * at the same path (OneNote "Notebook/Section") can add the note there too.
   */
  dropOnPath?: (noteId: string, path: readonly string[]) => void;
};
