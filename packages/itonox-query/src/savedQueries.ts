/**
 * Saved-query folders: the shape, the defaults a new space starts with, and
 * the changes to a space's folders. Stored in `space.data.query.folders`;
 * everything that reads or writes them goes through here.
 */
import "./augment";
import type { PropertyId } from "@itonox/core/properties";
import type { Space } from "@itonox/core/spaces";
import { queryPoints } from "./points";

export type SavedQueryLayout =
  | { as: "list" }
  | { as: "groups"; by: PropertyId }
  /** Legacy spaces may still contain this layout. Ordinary queries display as lists. */
  | { as: "tree"; by: PropertyId };

export type SavedQuery = {
  id: string;
  name: string;
  expression: string;
  layout: SavedQueryLayout;
};

/** The folders new spaces start with, as contributed to `queryPoints.defaultQueries`. */
export const defaultQueries = () => [
  ...queryPoints.defaultQueries.items(),
  ...queryPoints.customQueries.items().map(({ folder }) => folder),
];

export const customQuery = (expression: string) =>
  queryPoints.customQueries.items().find(({ folder }) => folder.expression === expression);

/** The folders of a space. */
export const foldersOf = (space: Pick<Space, "data">): readonly SavedQuery[] =>
  space.data?.query?.folders ?? [];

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
export function updateFolders<S extends Pick<Space, "data">>(
  space: S,
  change: (folders: SavedQuery[]) => SavedQuery[],
): S {
  const before = space.data?.query?.folders ?? [];
  const folders = change(before);
  if (folders === before) return space;
  const data: NonNullable<Space["data"]> = { ...space.data };
  if (folders.length) data.query = { folders };
  else delete data.query;
  if (Object.keys(data).length) return { ...space, data };
  const next = { ...space };
  delete next.data;
  return next;
}
