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
import { normalizeTag } from "@itonox/query/tagQuery";
import { parseUnifiedQuery } from "@itonox/query/unifiedQuery";
import { resolveSpaceIcon, type SpaceIcon } from "./themes";
import { findTagIcon, tagIcons } from "@itonox/property-types/look";
import { emptyGroupKey, groupByProperty } from "@itonox/query/query";
import { prop } from "@itonox/core/properties";
import type { Property, PropertyCatalog } from "@itonox/core/properties";

/** The folders of a note's Path property ("Work/Clients/Acme"). */
const pathSegments = (note: Note) =>
  (prop(note, "path") ?? "").split("/").map((part) => part.trim()).filter(Boolean);

import type { IndexedNote, QueryTree, QueryTreeNode, QueryView } from "@itonox/query/customQueries";
export type { IndexedNote, QueryTree, QueryTreeNode, QueryView } from "@itonox/query/customQueries";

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
 * A folder's notes in the order they were dragged into (the `order`
 * property, lowest first), then the notes never arranged, as they came.
 */
export function manualOrder<T>(items: readonly T[], note: (item: T) => Note): T[] {
  const arranged = items.filter((item) => prop(note(item), "order") !== undefined);
  if (!arranged.length) return [...items];
  const rest = items.filter((item) => prop(note(item), "order") === undefined);
  return [...arranged.sort((a, b) => prop(note(a), "order")! - prop(note(b), "order")!), ...rest];
}

/**
 * A folder's note ids, as listed, after `noteId` is put before or after
 * `targetId` (taken out of its old place first if it was there).
 */
export function arrangedIds(
  ids: readonly string[],
  noteId: string,
  targetId: string,
  before: boolean,
): string[] {
  const next = ids.filter((id) => id !== noteId);
  const at = next.indexOf(targetId);
  if (at < 0) return [...next, noteId];
  next.splice(before ? at : at + 1, 0, noteId);
  return next;
}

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
  const parsed = parseUnifiedQuery(expression, catalog, { legacy: true });
  const looks = new Map<string, Partial<BranchLook>>();
  if (!parsed.valid) return { results: [] as IndexedNote[], tree: emptyTree, looks };
  const results = indexed.filter(({ tags, item }) => parsed.match(item, tags));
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

export function queryView(
  indexed: readonly IndexedNote[],
  expression: string,
  catalog: PropertyCatalog,
  tree = false,
  decorators: readonly TreeDecorator[] = queryPoints.treeDecorators.items(),
): QueryView {
  if (tree) return queryTree(indexed, expression, catalog, decorators);
  const parsed = parseUnifiedQuery(expression, catalog, { legacy: true });
  const results = parsed.valid ? indexed.filter(({ tags, item }) => parsed.match(item, tags)) : [];
  return { results, tree: emptyTree, looks: new Map() };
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
  const parsed = parseUnifiedQuery(expression, catalog, { legacy: true });
  if (!parsed.valid) return { results: [], tree: emptyTree, looks: new Map() };
  const results = indexed.filter(({ tags, item }) => parsed.match(item, tags));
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

export const treeOpenStorageKey = "queryTreeOpen";

/** Open state key of a saved query; its branches add `:<branch key>`. */
export const queryOpenKey = (expression: string) => `query:${expression}`;

export function loadTreeOpen(): Set<string> {
  const parsed = readPreference(
    treeOpenStorageKey
  );
  const fallback = new Set(
    queryPoints.customQueries.items().map(({ folder }) => queryOpenKey(folder.expression)),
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

