import { normalizeSearch, rankSearchItems, searchTerms } from "./fuzzySearch";
import type { Component } from "solid-js";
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

/** Reactive inputs for the entire sidebar entry, including its heading.
 * Use data-sidebar-query={folder.expression} on the menu target. */
export type CustomQueryProps = {
  folder: SavedQuery;
  activeId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notes: readonly Note[];
  catalog: PropertyCatalog;
};

/** Only folder metadata is persisted. A component can render any Solid UI. */
export type CustomQuery = {
  folder: SavedQuery;
  component: Component<CustomQueryProps>;
  aliases?: readonly string[];
  /** Optional data for extensions opting into the sidebar's tree controls. */
  build?: (notes: readonly IndexedNote[], catalog: PropertyCatalog) => QueryView;
  /**
   * Takes a note dropped on the query's heading, or next to a note listed at
   * its root. Without it the heading takes no drops.
   */
  onDrop?: (noteId: string, copy?: boolean) => void;
  /** How a drop on the heading lands; `undefined` refuses it. Defaults to "copy". */
  dropEffect?: (noteId: string) => "copy" | "move" | undefined;
  /** Drop a result onto All notes to make an independent local copy. */
  copyToLibrary?: (noteId: string) => void;
  actions?: () => readonly TreeAction[];
  noteActions?: (note: Note) => readonly TreeAction[];
};

/** A tree definition can be paired with the sidebar's TreeQueryFolder renderer. */
export type TreeQueryDefinition = Omit<CustomQuery, "component" | "build"> & {
  build: NonNullable<CustomQuery["build"]>;
};

/** A plain search saved before the extension was installed defaults to
 * its expression as the title. Preserve deliberate renames. */
export function customFolder(definition: SavedQuery, saved: SavedQuery): SavedQuery {
  return saved.name === saved.expression ? { ...saved, name: definition.name } : saved;
}

export function searchCustomQueries(
  input: string,
  queries: readonly CustomQuery[],
  folders: readonly SavedQuery[],
) {
  const term = normalizeSearch(input.trim());
  if (!term) return [];
  const saved = new Map(folders.map((folder) => [folder.expression, folder]));
  const entries = queries.map(({ folder, aliases }) => {
    const current = saved.get(folder.expression);
    const names = [folder.name, folder.expression, ...(aliases ?? [])];
    if (current) names.push(current.name);
    return {
      folder: current ? customFolder(folder, current) : folder,
      saved: !!current,
      exact: names.some((name) => normalizeSearch(name) === term),
      text: names.join(" "),
    };
  });
  return rankSearchItems(entries, searchTerms(term), (entry) => entry.text);
}
