/**
 * Tag parents: an explicit hierarchy on top of flat tags. A tag may name one
 * or more parent tags; a note with the tag sits under whichever parent it also
 * carries (so `welcome` can live in every notebook). Parents come from tag
 * settings and from extensions (`registerTagParents`), such as a sync that
 * knows where each synced page lives.
 *
 * Tree queries place notes by these parents first and fall back to inferring
 * a tree from tag overlap (tagTree.ts) only for notes with no such tags.
 */

import { createRegistry } from "@itonox/core/extensions";
import type { Note } from "@itonox/notes";
import type { TagTree, TagTreeNode } from "./tagTree";

/** Normalized tag -> its parent tags, most likely first. */
export type TagParents = ReadonlyMap<string, readonly string[]>;
export const noParents: TagParents = new Map();

function add(map: Map<string, string[]>, tag: string, parent: string) {
  if (!tag || !parent || tag === parent) return;
  const list = map.get(tag);
  if (!list) map.set(tag, [parent]);
  else if (!list.includes(parent)) list.push(parent);
}

/** Tag parents an extension derives from the notes (after the ones set in tag settings). */
export type TagParentSource = {
  id: string;
  /** Shown as "From <label>: …" in the tag editor. */
  label: string;
  parents: (notes: readonly Note[]) => ReadonlyMap<string, readonly string[]>;
};
const tagParentRegistry = createRegistry<TagParentSource>();
export const tagParentSources = tagParentRegistry.items;
export const registerTagParents = tagParentRegistry.register;

/** Parent links from root-first tag chains: each tag's parent is the one before it. */
export function parentsFromChains(
  chains: Iterable<readonly string[]>,
): Map<string, string[]> {
  const parents = new Map<string, string[]>();
  for (const chain of chains)
    for (let i = 1; i < chain.length; i++) add(parents, chain[i]!, chain[i - 1]!);
  return parents;
}

/** Combine parent maps; earlier maps' parents come first. */
export function mergeParents(
  ...maps: readonly ReadonlyMap<string, readonly string[]>[]
): Map<string, string[]> {
  const merged = new Map<string, string[]>();
  for (const map of maps)
    for (const [tag, list] of map) for (const parent of list) add(merged, tag, parent);
  return merged;
}

export type ParentEntry<T> = {
  item: T;
  /** The note's normalized tags. */
  tags: ReadonlySet<string>;
  /** Where the note really lives (a synced page's section), if known. */
  home?: string;
};

/**
 * Arrange notes by tag parents. `stop` tags (the query's own terms) are the
 * root and never appear as branches; `skip` tags (set never to be folders)
 * are left out of the hierarchy. Returns the tree of placed notes and the
 * notes no parent relation covers.
 */
export function buildParentTree<T>(
  entries: readonly ParentEntry<T>[],
  parents: TagParents,
  stop: ReadonlySet<string> = new Set(),
  skip: ReadonlySet<string> = new Set(),
): { tree: TagTree<T>; rest: ParentEntry<T>[] } {
  const known = new Set<string>();
  for (const [tag, list] of parents) {
    known.add(tag);
    for (const parent of list) known.add(parent);
  }
  const inTree = (tag: string) => known.has(tag) && !stop.has(tag) && !skip.has(tag);

  /** Root-first path to `tag`, preferring parents the note carries. */
  function pathTo(tag: string, tags: ReadonlySet<string>) {
    const path = [tag];
    const seen = new Set(path);
    let current = tag;
    for (;;) {
      const list = (parents.get(current) ?? []).filter(
        (parent) => inTree(parent) && !seen.has(parent),
      );
      const next = list.find((parent) => tags.has(parent)) ?? list[0];
      if (!next) break;
      path.unshift(next);
      seen.add(next);
      current = next;
    }
    return path;
  }

  type Branch = { node: TagTreeNode<T>; branches: Map<string, Branch>; ids: Set<T> };
  const root: Branch = {
    node: { key: "", tag: "", path: [], children: [], items: [], all: [] },
    branches: new Map(),
    ids: new Set(),
  };
  const rest: ParentEntry<T>[] = [];

  for (const entry of entries) {
    const own = [...entry.tags].filter(inTree);
    if (!own.length) {
      rest.push(entry);
      continue;
    }
    const paths =
      entry.home && inTree(entry.home)
        ? [pathTo(entry.home, entry.tags)]
        : own.map((tag) => pathTo(tag, entry.tags));
    // Keep only the deepest places: drop a path that another one extends.
    const leaves = paths.filter(
      (path, index) =>
        !paths.some(
          (other, j) =>
            j !== index &&
            other.length > path.length &&
            path.every((tag, k) => other[k] === tag),
        ) &&
        paths.findIndex((other) => other.join("/") === path.join("/")) === index,
    );
    for (const path of leaves) {
      let branch = root;
      for (const tag of path) {
        let child = branch.branches.get(tag);
        if (!child) {
          const childPath = [...branch.node.path, tag];
          child = {
            node: {
              key: childPath.join("/"),
              tag,
              path: childPath,
              children: [],
              items: [],
              all: [],
            },
            branches: new Map(),
            ids: new Set(),
          };
          branch.branches.set(tag, child);
          branch.node.children.push(child.node);
        }
        if (!child.ids.has(entry.item)) {
          child.ids.add(entry.item);
          child.node.all.push(entry.item);
        }
        branch = child;
      }
      if (!branch.node.items.includes(entry.item)) branch.node.items.push(entry.item);
    }
  }

  const sort = (nodes: TagTreeNode<T>[]) => {
    nodes.sort((a, b) => a.tag.localeCompare(b.tag, undefined, { sensitivity: "base" }));
    for (const node of nodes) sort(node.children);
  };
  sort(root.node.children);
  return { tree: { children: root.node.children, items: [] }, rest };
}

/**
 * Put an inferred tree's branches and loose notes next to a parent tree's.
 * The inferred tree must not branch on parent-tree tags (keys stay unique).
 */
export function mergeTrees<T>(declared: TagTree<T>, inferred: TagTree<T>): TagTree<T> {
  return {
    children: [...declared.children, ...inferred.children].sort((a, b) =>
      a.tag.localeCompare(b.tag, undefined, { sensitivity: "base" }),
    ),
    items: [...declared.items, ...inferred.items],
  };
}

/** Every tag that takes part in a parent relation. */
export function parentTreeTags(parents: TagParents) {
  const tags = new Set<string>();
  for (const [tag, list] of parents) {
    tags.add(tag);
    for (const parent of list) tags.add(parent);
  }
  return tags;
}
