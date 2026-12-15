import {
  BookOpen,
  Briefcase,
  Camera,
  Code,
  FlaskConical,
  Folder,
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
import type { Note } from "@itonox/core/notes";
import { queryPoints } from "@itonox/query/points";
import type { BranchLook, TreeDecorator } from "@itonox/query/treeDecorators";
export type { BranchLook } from "@itonox/query/treeDecorators";
import { normalizeTag, parseTagQuery } from "@itonox/query/tagQuery";
import { resolveSpaceIcon, type SpaceIcon } from "./themes";
import { findTagIcon, tagIcons } from "@itonox/property-types/look";
import { emptyGroupKey, groupByProperty } from "@itonox/query/query";
import { prop } from "@itonox/core/properties";
import type { Property, PropertyCatalog } from "@itonox/core/properties";

/** The folders of a note's Path property ("Work/Clients/Acme"). */
const pathSegments = (note: Note) =>
  (prop(note, "path") ?? "").split("/").map((part) => part.trim()).filter(Boolean);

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

/** Key of the branch for the folder `segments` of the Path property. */
export const pathBranchKey = (segments: readonly string[]) => "path:" + segments.join("/");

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

/** Resolve any space icon name (falling back to Sparkles for unknown names). */
export const spaceIconNode = (name: string): IconNode =>
  spaceIconNodes[resolveSpaceIcon(name)];

export const emptyTree: QueryTree<Note> = { children: [], items: [] };

/**
 * Nest the query's matching notes. A note a tree decorator claims sits in
 * that source's folders; any other note sits in the folders of its Path
 * property ("Work/Clients/Acme"). Notes without a path are listed after the
 * branches at the root.
 */
export function queryTree(
  indexed: readonly IndexedNote[],
  expression: string,
  catalog: PropertyCatalog,
  decorators: readonly TreeDecorator[] = queryPoints.treeDecorators.items(),
) {
  const { match } = parseTagQuery(expression, catalog);
  const looks = new Map<string, Partial<BranchLook>>();
  if (!match) return { results: [] as IndexedNote[], tree: emptyTree, looks };
  const results = indexed.filter(({ tags, item }) => match(tags, item));
  const roots: QueryTreeNode<Note>[] = [];
  const branches = new Map<string, QueryTreeNode<Note>>();
  const rootItems: Note[] = [];
  const place = (item: Note, levels: { key: string; path: readonly string[]; look: Partial<BranchLook> }[]) => {
    let children = roots;
    levels.forEach((level, depth) => {
      let node = branches.get(level.key);
      if (!node) {
        node = { key: level.key, tag: "", path: level.path, children: [], items: [], all: [] };
        branches.set(level.key, node);
        looks.set(level.key, level.look);
        children.push(node);
      }
      node.all.push(item);
      if (depth === levels.length - 1) node.items.push(item);
      children = node.children;
    });
  };
  for (const { item } of results) {
    const decorated = decorators.flatMap((decorator) => {
      const path = decorator.path?.(item);
      return path?.length ? [{ decorator, path }] : [];
    })[0];
    if (decorated) {
      place(
        item,
        decorated.path.map((level) => ({
          key: decorated.decorator.id + ":" + level.key,
          path: [],
          look: level,
        })),
      );
      continue;
    }
    const segments = pathSegments(item);
    if (!segments.length) rootItems.push(item);
    else
      place(
        item,
        segments.map((label, depth) => {
          const path = segments.slice(0, depth + 1);
          return { key: pathBranchKey(path), path, look: { label, icon: Folder } };
        }),
      );
  }
  const sort = (nodes: QueryTreeNode<Note>[]) => {
    nodes.sort((a, b) => looks.get(a.key)!.label!.localeCompare(looks.get(b.key)!.label!));
    for (const node of nodes) sort(node.children);
  };
  sort(roots);
  return { results, tree: sourceOrder({ children: roots, items: rootItems }, decorators), looks };
}

/**
 * Levels holding nothing but one source's notes are listed in that source's
 * order (a sync's pages oldest first); ties keep their order.
 */
function sourceOrder(tree: QueryTree<Note>, decorators: readonly TreeDecorator[]): QueryTree<Note> {
  const ordering = decorators.flatMap((decorator) => (decorator.order ? [decorator.order] : []));
  if (!ordering.length) return tree;
  const order = (items: Note[]) => {
    if (items.length < 2) return items;
    const by = ordering.find((entry) => items.every(entry.owns));
    return by ? [...items].sort(by.compare) : items;
  };
  const node = (n: QueryTreeNode<Note>): QueryTreeNode<Note> => ({
    ...n,
    children: n.children.map(node),
    items: order(n.items),
  });
  return { children: tree.children.map(node), items: order(tree.items) };
}

/** A saved query and everything shown for it while open. */
export type QueryView = ReturnType<typeof queryTree> & {
  looks: Map<string, Partial<BranchLook>>;
};

export function queryView(
  indexed: readonly IndexedNote[],
  expression: string,
  catalog: PropertyCatalog,
  tree = false,
  decorators: readonly TreeDecorator[] = queryPoints.treeDecorators.items(),
): QueryView {
  const shown = queryTree(indexed, expression, catalog, decorators);
  return tree ? shown : { ...shown, looks: new Map() };
}

/**
 * A saved query grouped by one property: a branch per value, in the
 * property's order, then one for notes without a value. New notes get their
 * branch's value: a tag for the Tags property, a property value otherwise.
 */
export function groupedView(
  indexed: readonly IndexedNote[],
  expression: string,
  def: Property,
  catalog: PropertyCatalog,
): QueryView {
  const { match } = parseTagQuery(expression, catalog);
  if (!match) return { results: [], tree: emptyTree, looks: new Map() };
  const results = indexed.filter(({ tags, item }) => match(tags, item));
  const looks = new Map<string, Partial<BranchLook>>();
  const iconName = findTagIcon(def.icon);
  const children = groupByProperty(
    results.map(({ item }) => item),
    def,
    catalog,
  ).map((group): QueryTreeNode<Note> => {
    const key = `${def.id}=${group.key}`;
    const tag = def.id === "tags" && group.key !== emptyGroupKey ? normalizeTag(group.key) : "";
    looks.set(key, {
      label: group.label,
      ...(!tag && group.initial !== undefined && { initial: { [def.id]: group.initial } }),
      ...(iconName && group.key !== emptyGroupKey && { icon: tagIcons[iconName] }),
    });
    return {
      key,
      tag,
      path: tag ? [tag] : [],
      children: [],
      items: group.items,
      all: group.items,
    };
  });
  return { results, tree: { children, items: [] }, looks };
}

import { readPreference, writePreference } from "@itonox/core/preferences";
import { defaultQueries } from "@itonox/query/savedQueries";

export const treeOpenStorageKey = "queryTreeOpen";

/** Open state key of a saved query; its branches add `:<branch key>`. */
export const queryOpenKey = (expression: string) => `query:${expression}`;

export function loadTreeOpen(): Set<string> {
  const parsed = readPreference(
    treeOpenStorageKey
  );
  // Default folders shown as trees (synced sources) start open.
  const fallback = new Set(
    defaultQueries().flatMap((query) =>
      query.layout.as === "tree" ? [queryOpenKey(query.expression)] : [],
    ),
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
  writePreference(treeOpenStorageKey, [...open]);
}

