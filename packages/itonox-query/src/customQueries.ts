import type { Note } from "@itonox/core/notes";
import type { PropertyCatalog } from "@itonox/core/properties";
import type { SavedQuery } from "./savedQueries";
import type { BranchLook, TreeAction } from "./treeDecorators";

export type IndexedNote = {
  item: Note;
  tags: ReadonlySet<string>;
};

/** A branch of a query tree. */
export type QueryTreeNode<T> = {
  /** Stable id: "path:" and the folders from the root, or a source's key. */
  key: string;
  /** The branch's plain tag; empty for path and property group branches. */
  tag: string;
  /** The folder names from the root down to this node (a group's tag). */
  path: readonly string[];
  children: QueryTreeNode<T>[];
  /** Notes at this level that no child branch covers. */
  items: T[];
  /** Every note in this branch, including its children. */
  all: T[];
};

export type QueryTree<T> = {
  children: QueryTreeNode<T>[];
  items: T[];
};

export type QueryView = {
  results: IndexedNote[];
  tree: QueryTree<Note>;
  looks: Map<string, Partial<BranchLook>>;
};

/** Only folder metadata is persisted. The owning extension builds the entire
 * view reactively while open, including empty branches and their actions. */
export type CustomQuery = {
  folder: SavedQuery;
  build: (notes: readonly IndexedNote[], catalog: PropertyCatalog) => QueryView;
  /** Drop a result onto All notes to make an independent local copy. */
  copyToLibrary?: (noteId: string) => void;
  actions?: () => readonly TreeAction[];
  noteActions?: (note: Note) => readonly TreeAction[];
};
