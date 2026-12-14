/**
 * Tree decorators: how extensions dress up saved-query trees. A synced
 * source (a notebook service) names the branches standing for its locations,
 * gives them icons, accepts notes dropped on them, adds menu items, and
 * orders its pages. Sources can supply an ordered path independent of tags.
 */
import { createRegistry } from "@itonox/core/extensions";
import type { Note } from "@itonox/notes";
import type { IconNode } from "@itonox/ui/Icon";

export type TreeAction = { id: string; label: string; icon: IconNode; run: () => void };

/** How a tag tree branch looks and what it does. */
export type BranchLook = {
  initial?: import("@itonox/tags/properties/types").PropertyValues;
  label: string;
  icon: IconNode;
  /** Takes a note dragged onto the branch (e.g. uploads it there). */
  drop?: (noteId: string) => void;
  /** Replaces "New note in …", which otherwise tags a new note for the branch. */
  create?: () => void;
  /** Extra context-menu items for the branch. */
  actions?: readonly TreeAction[];
};

export type TreeDecorator = {
  id: string;
  /** Ordered source folders with stable, source-wide keys. */
  path?: (note: Note) => (BranchLook & { key: string })[] | undefined;
  /** The tag of the folder a note really lives in (a synced page's section), if known. */
  home?: (note: Note) => string | undefined;
  /**
   * Levels holding only notes this decorator `owns` are sorted with
   * `compare` (a sync lists pages in the source's order).
   */
  order?: { owns: (note: Note) => boolean; compare: (a: Note, b: Note) => number };
  /** The look of the branch for `tag`, from one note under it; undefined when the tag isn't the source's. */
  branch?: (tag: string, note: Note) => Partial<BranchLook> | undefined;
  /** Context-menu items for a note. */
  noteActions?: (note: Note) => readonly TreeAction[];
};

const treeDecoratorRegistry = createRegistry<TreeDecorator>();
export const treeDecorators = treeDecoratorRegistry.items;
export const registerTreeDecorator = treeDecoratorRegistry.register;
