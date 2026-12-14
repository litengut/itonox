import {
  BookOpen,
  Bookmark,
  Briefcase,
  Camera,
  Code,
  Folder,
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
import type { IconNode } from "../ui/Icon";
import type { OneNoteSectionTarget } from "../../onenote/types";
import { oneNoteLevels } from "../../onenote/tags";
import { levelTarget, type OneNoteOpenTarget } from "../../onenote/links";
import { noteCreationDate, type Note } from "../notes";
import { isCreatedTag, normalizeTag, parseTagQuery } from "../tagQuery";
import { isTimeTag } from "../timeTags";
import {
  buildTagTree,
  ownedTags,
  walkTagTree,
  type TagTree,
  type TagTreeNode,
} from "../tagTree";
import {
  buildParentTree,
  mergeTrees,
  noParents,
  parentTreeTags,
  type TagParents,
} from "../tagParents";
import type { SpaceIcon } from "../app/spaces";
import { tagIcons } from "../sidebarModel";
import { emptyGroupKey, groupByProperty } from "../properties/query";
import type { PropertyDefinition, PropertyValues } from "../properties/types";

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
 * parents (tag settings, OneNote) are placed by those; the rest form a tree
 * inferred from their own tags. Tags set to "always" or "never" be folders
 * override what the tree would infer.
 */
export function queryTree(
  indexed: readonly IndexedNote[],
  expression: string,
  folders: FolderOverrides = noOverrides,
  parents: TagParents = noParents,
) {
  const { match, terms } = parseTagQuery(expression);
  if (!match) return { results: [] as IndexedNote[], tree: emptyTree };
  const matched = indexed.map(({ tags, item }) => match(tags, item));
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
      home: entry.item.oneNote
        ? [...oneNoteLevels(entry.item.oneNote).keys()].at(-1)
        : undefined,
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
  return { results, tree: oneNoteOldestFirst(tree) };
}

/**
 * OneNote pages are listed oldest first, like in OneNote itself. Only levels
 * holding nothing but OneNote pages are reordered; ties keep their order.
 */
function oneNoteOldestFirst(tree: TagTree<Note>): TagTree<Note> {
  const order = (items: Note[]) =>
    items.length > 1 && items.every((item) => item.oneNote)
      ? [...items].sort((a, b) =>
          noteCreationDate(a).localeCompare(noteCreationDate(b)),
        )
      : items;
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

/** How a tag tree branch looks and what can be dropped on it. */
export type BranchLook = {
  initial?: PropertyValues;
  label: string;
  icon: IconNode;
  /** Dropping a note here uploads it to this OneNote section. */
  section?: OneNoteSectionTarget;
  /** The OneNote notebook, group or section this branch stands for. */
  oneNote?: OneNoteOpenTarget;
};

const oneNoteIcons = {
  notebook: BookOpen,
  group: Folder,
  section: Bookmark,
} satisfies Record<string, IconNode>;

/**
 * How branches of a query tree look beyond their tag: a branch whose tag is a
 * level of a synced source (a OneNote notebook, section group or section)
 * takes that level's name and icon, and a section accepts uploads. Any query
 * shown as a tree gets this; the tree itself is plain tags.
 */
export function branchLooks(tree: TagTree<Note>) {
  const looks = new Map<string, Partial<BranchLook>>();
  walkTagTree(tree.children, (node) => {
    for (const item of node.all) {
      if (!item.oneNote) continue;
      const level = oneNoteLevels(item.oneNote).get(node.tag);
      if (!level) continue;
      const link = item.oneNote;
      looks.set(node.key, {
        label: level.name,
        icon: oneNoteIcons[level.kind],
        oneNote: levelTarget(link, node.tag),
        section:
          level.kind === "section"
            ? {
                siteUrl: link.siteUrl,
                notebookId: link.notebookId,
                notebookName: link.notebookName,
                sectionPath: link.sectionPath,
                sectionName: link.sectionName,
                groupPath: link.groupPath,
              }
            : undefined,
      });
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
): QueryView {
  const shown = queryTree(indexed, expression, folders, parents);
  return { ...shown, looks: tree ? branchLooks(shown.tree) : new Map() };
}

/**
 * A saved query grouped by one property: a branch per value, in the
 * property's order, then one for notes without a value. New notes inherit
 * their branch's editable value.
 */
export function groupedView(
  indexed: readonly IndexedNote[],
  expression: string,
  def: PropertyDefinition,
): QueryView {
  const { match } = parseTagQuery(expression);
  if (!match) return { results: [], tree: emptyTree, looks: new Map() };
  const results = indexed.filter(({ tags, item }) => match(tags, item));
  const looks = new Map<string, Partial<BranchLook>>();
  const children = groupByProperty(
    results.map(({ item }) => item),
    def,
  ).map((group): TagTreeNode<Note> => {
    const key = `${def.id}=${group.key}`;
    looks.set(key, {
      label: group.label,
      ...(group.initial !== undefined && { initial: { [def.id]: group.initial } }),
      ...(def.icon && group.key !== emptyGroupKey && { icon: tagIcons[def.icon] }),
    });
    return {
      key,
      tag: group.tag ?? `${def.key}:${group.label}`.toLowerCase(),
      path: group.tag ? [group.tag] : [],
      children: [],
      items: group.items,
      all: group.items,
    };
  });
  return { results, tree: { children, items: [] }, looks };
}

import { readPreference, writePreference } from "../app/preferences";

export const treeOpenStorageKey = "queryTreeOpen";

/** Open state key of a saved query; its branches add `:<branch key>`. */
export const queryOpenKey = (expression: string) => `query:${expression}`;

export function loadTreeOpen(): Set<string> {
  const parsed = readPreference<unknown>(
    treeOpenStorageKey,
    "itonox-query-tree-open",
  );
  const fallback = new Set([queryOpenKey("onenote")]);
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
