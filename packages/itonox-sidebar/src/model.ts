import {
  BookOpen,
  Briefcase,
  Camera,
  Code,
  FlaskConical,
  Globe,
  GraduationCap,
  Heart,
  House,
  Leaf,
  Lightbulb,
  Mountain,
  Music,
  PenTool,
  Rocket,
  Sparkles,
} from "lucide";
import type { IconNode } from "@itonox/ui/Icon";
import type { Note } from "@itonox/notes";
import { treeDecorators, type BranchLook, type TreeDecorator } from "./treeDecorators";
export type { BranchLook } from "./treeDecorators";
import { isCreatedTag, normalizeTag, parseTagQuery } from "@itonox/tags/tagQuery";
import { isTimeTag } from "@itonox/tags/timeTags";
import {
  buildTagTree,
  ownedTags,
  walkTagTree,
  type TagTree,
  type TagTreeNode,
} from "@itonox/tags/tagTree";
import {
  buildParentTree,
  mergeTrees,
  noParents,
  parentTreeTags,
  type TagParents,
} from "@itonox/tags/tagParents";
import type { SpaceIcon } from "@itonox/core/spaces";

export type IndexedNote = {
  item: Note;
  /** Normalized tags in the note's own order. */
  order: readonly string[];
  /** Tags that may form tree branches, in the note's order (structuralTags). */
  structure: readonly string[];
  tags: ReadonlySet<string>;
};

/** Tags the user set to always or never be folders (the Folder tag option). */
export type FolderOverrides = {
  always: ReadonlySet<string>;
  never: ReadonlySet<string>;
};
export const noOverrides: FolderOverrides = {
  always: new Set(),
  never: new Set(),
};

/** Lucide icons a space can use, by the names in `spaceIcons`. */
export const spaceIconNodes: Record<SpaceIcon, IconNode> = {
  Sparkles,
  Briefcase,
  BookOpen,
  GraduationCap,
  FlaskConical,
  Code,
  PenTool,
  Lightbulb,
  Heart,
  Home: House,
  Globe,
  Music,
  Camera,
  Leaf,
  Mountain,
  Rocket,
};

/**
 * Tags the AI indexer suggested are topics, not structure: a tag the AI put
 * on most of the notes that carry it doesn't form tree branches. A tag that is
 * mostly applied by hand or by sync still counts on every note, even where
 * the AI suggested it too.
 */
export function structuralTags(notes: readonly Note[]) {
  const lower = (tags?: readonly string[]) =>
    new Set((tags ?? []).map(normalizeTag));
  const byHand = new Map<string, number>();
  const byAI = new Map<string, number>();
  const suggested = notes.map((note) => lower(note.ai?.tags));
  notes.forEach((note, index) => {
    for (const tag of lower(note.tags)) {
      const count = suggested[index]!.has(tag) ? byAI : byHand;
      count.set(tag, (count.get(tag) ?? 0) + 1);
    }
  });
  return (index: number, tags: readonly string[]) =>
    tags.filter(
      (tag) =>
        !suggested[index]!.has(tag) ||
        (byHand.get(tag) ?? 0) >= (byAI.get(tag) ?? 0),
    );
}

export const emptyTree: TagTree<Note> = { children: [], items: [] };

/**
 * Run a tag query and arrange its results as a tree. Notes carrying tags with
 * parents (tag settings, extensions) are placed by those; the rest form a tree
 * inferred from their own tags. Tags set to "always" or "never" be folders
 * override what the tree would infer.
 */
export function queryTree(
  indexed: readonly IndexedNote[],
  expression: string,
  folders: FolderOverrides = noOverrides,
  parents: TagParents = noParents,
  decorators: readonly TreeDecorator[] = treeDecorators(),
) {
  const { match, terms } = parseTagQuery(expression);
  if (!match) return { results: [] as IndexedNote[], tree: emptyTree };
  const matched = indexed.map(({ tags }) => match(tags));
  const facets = ownedTags(indexed, (index) => matched[index]!, terms);
  // Automatic tags (creation date, modified:…, opened:…) filter notes but
  // never become folders in the tree.
  for (const tag of facets)
    if (isCreatedTag(tag) || isTimeTag(tag)) facets.delete(tag);
  for (const tag of folders.never) facets.delete(tag);
  for (const tag of folders.always) if (!terms.has(tag)) facets.add(tag);
  const results = indexed.filter((_, index) => matched[index]);
  const declared = buildParentTree(
    results.map((entry) => ({
      item: entry,
      tags: entry.tags,
      home: homeOf(entry.item, decorators),
    })),
    parents,
    terms,
    folders.never,
  );
  for (const tag of parentTreeTags(parents)) facets.delete(tag);
  const inferred = buildTagTree(
    declared.rest.map(({ item: { item, order, structure } }) => ({
      item,
      tags: folders.always.size
        ? order.filter(
            (tag) => structure.includes(tag) || folders.always.has(tag),
          )
        : structure,
    })),
    facets,
  );
  const tree = mergeTrees(mapTree(declared.tree, ({ item }) => item), inferred);
  return { results, tree: sourceOrder(tree, decorators) };
}

function homeOf(note: Note, decorators: readonly TreeDecorator[]) {
  for (const decorator of decorators) {
    const home = decorator.home?.(note);
    if (home) return home;
  }
  return undefined;
}

/**
 * Levels holding nothing but one source's notes are listed in that source's
 * order (a sync's pages oldest first); ties keep their order.
 */
function sourceOrder(tree: TagTree<Note>, decorators: readonly TreeDecorator[]): TagTree<Note> {
  const ordering = decorators.flatMap((decorator) => (decorator.order ? [decorator.order] : []));
  if (!ordering.length) return tree;
  const order = (items: Note[]) => {
    if (items.length < 2) return items;
    const by = ordering.find((entry) => items.every(entry.owns));
    return by ? [...items].sort(by.compare) : items;
  };
  const node = (n: TagTreeNode<Note>): TagTreeNode<Note> => ({
    ...n,
    children: n.children.map(node),
    items: order(n.items),
  });
  return { children: tree.children.map(node), items: order(tree.items) };
}

function mapTree<A, B>(tree: TagTree<A>, map: (item: A) => B): TagTree<B> {
  const node = (n: TagTreeNode<A>): TagTreeNode<B> => ({
    ...n,
    children: n.children.map(node),
    items: n.items.map(map),
    all: n.all.map(map),
  });
  return { children: tree.children.map(node), items: tree.items.map(map) };
}

/**
 * How branches of a query tree look beyond their tag: a branch whose tag
 * stands for a location of a synced source takes the look its decorator
 * gives (name, icon, drop and menu actions). Any query shown as a tree gets
 * this; the tree itself is plain tags.
 */
export function branchLooks(
  tree: TagTree<Note>,
  decorators: readonly TreeDecorator[] = treeDecorators(),
) {
  const looks = new Map<string, Partial<BranchLook>>();
  const decorating = decorators.filter((decorator) => decorator.branch);
  if (!decorating.length) return looks;
  walkTagTree(tree.children, (node) => {
    for (const item of node.all)
      for (const decorator of decorating) {
        const look = decorator.branch!(node.tag, item);
        if (!look) continue;
        looks.set(node.key, look);
        return;
      }
  });
  return looks;
}

/** A saved query and everything shown for it while open. */
export type QueryView = ReturnType<typeof queryTree> & {
  looks: Map<string, Partial<BranchLook>>;
};

export function queryView(
  indexed: readonly IndexedNote[],
  expression: string,
  folders: FolderOverrides = noOverrides,
  tree = false,
  parents: TagParents = noParents,
  decorators: readonly TreeDecorator[] = treeDecorators(),
): QueryView {
  const shown = queryTree(indexed, expression, folders, parents, decorators);
  return { ...shown, looks: tree ? branchLooks(shown.tree, decorators) : new Map() };
}

import { readPreference, writePreference } from "@itonox/core/preferences";
import { defaultQueries } from "@itonox/core/spaces";

export const treeOpenStorageKey = "queryTreeOpen";

/** Open state key of a saved query; its branches add `:<branch key>`. */
export const queryOpenKey = (expression: string) => `query:${expression}`;

export function loadTreeOpen(): Set<string> {
  const parsed = readPreference<unknown>(
    treeOpenStorageKey,
    "itonox-query-tree-open",
  );
  // Default folders shown as trees (synced sources) start open.
  const fallback = new Set(
    defaultQueries().flatMap((query) => (query.tree ? [queryOpenKey(query.expression)] : [])),
  );
  if (parsed === undefined) return fallback;
  return Array.isArray(parsed)
    ? new Set(
        parsed
          .filter((v): v is string => typeof v === "string"),
      )
    : fallback;
}

export function saveTreeOpen(open: ReadonlySet<string>) {
  writePreference(treeOpenStorageKey, [...open], "itonox-query-tree-open");
}

/** Whether a note's tags include `tag`, ignoring case. */
export function hasTag(note: Note | undefined, tag: string) {
  return !!note?.tags?.some((item) => item.toLowerCase() === tag.toLowerCase());
}
