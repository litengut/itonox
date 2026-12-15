/**
 * Saved-query folders: the shape, the defaults a new space starts with, and
 * the changes to a space's folders. They are stored on the space for now
 * (`Space.queries`); everything that reads or writes them goes through here.
 */
import type { Space } from "@itonox/core/spaces";
import { queryPoints } from "./points";

export type SavedQuery = Space["queries"][number];

/** The folders new spaces start with, as contributed to `queryPoints.defaultQueries`. */
export const defaultQueries = () => queryPoints.defaultQueries.items();

/** The folders of a space. */
export const foldersOf = (space: Pick<Space, "queries">): readonly SavedQuery[] => space.queries;

/** The folder with this expression. */
export const findFolder = (folders: readonly SavedQuery[], expression: string) =>
  folders.find((folder) => folder.expression === expression);

/** The default folders a list doesn't have yet (by expression). */
export function missingDefaults(folders: readonly SavedQuery[]) {
  const have = new Set(folders.map(({ expression }) => expression));
  return defaultQueries().filter(({ expression }) => !have.has(expression));
}

/** The folders plus the defaults they lack. */
export const withDefaultQueries = (folders: readonly SavedQuery[]): SavedQuery[] => [
  ...folders,
  ...missingDefaults(folders),
];

export const addFolder = (folders: readonly SavedQuery[], folder: SavedQuery): SavedQuery[] => [
  ...folders,
  folder,
];

export const removeFolder = (folders: readonly SavedQuery[], folder: SavedQuery): SavedQuery[] =>
  folders.filter((item) => item !== folder);

export const updateFolder = (
  folders: readonly SavedQuery[],
  folder: SavedQuery,
  changes: Partial<SavedQuery>,
): SavedQuery[] => folders.map((item) => (item === folder ? { ...item, ...changes } : item));

/** The space with its folders replaced by `change(folders)`; the same space when unchanged. */
export function updateFolders<S extends Pick<Space, "queries">>(
  space: S,
  change: (folders: SavedQuery[]) => SavedQuery[],
): S {
  const queries = change(space.queries);
  return queries === space.queries ? space : { ...space, queries };
}
