import { isSameDay } from "date-fns";
import { createContext, createMemo, createSignal, useContext } from "solid-js";
import { useApp } from "../app/context";
import { rankSearchItems, searchTerms } from "../fuzzySearch";
import { activityTab, activityTabId, type Note } from "../notes";
import { propertyDefinitions } from "../properties/model";
import {
  normalizeTag,
  noteTags,
  parseTagQuery,
  tagQueryTerm,
  tagsMatching,
} from "../tagQuery";
import type { Category } from "../sidebarModel";
import { tagIcons } from "../sidebarModel";
import { Folder } from "lucide";
import { dataTagText, splitDataTag } from "../tags/dataTags";
import { walkTagTree, type TagTreeNode } from "../tagTree";
import { mergeParents, oneNoteParents, type TagParents } from "../tagParents";
import {
  groupedView,
  loadTreeOpen,
  queryOpenKey,
  queryView,
  saveTreeOpen,
  structuralTags,
  type BranchLook,
  type FolderOverrides,
  type IndexedNote,
  type QueryView,
} from "./model";

/** What the pointer was over when a context menu opened. */
export type ContextTarget = {
  expression?: string;
  tag?: string;
  noteId?: string;
  treeBranch?: string;
  /** The saved query whose tree `treeBranch` is in. */
  treeQuery?: string;
  spaceId?: string;
};

export const contextSelector =
  "[data-sidebar-query], [data-sidebar-note], [data-sidebar-tag], [data-sidebar-tree-branch], [data-sidebar-space]";

export function contextTargetOf(target: EventTarget | null): ContextTarget {
  const row =
    target instanceof Element
      ? target.closest<HTMLElement>(contextSelector)
      : null;
  return {
    expression: row?.dataset.sidebarQuery,
    noteId: row?.dataset.sidebarNote,
    tag: row?.dataset.sidebarTag,
    treeBranch: row?.dataset.sidebarTreeBranch,
    treeQuery: row?.dataset.sidebarTreeQuery,
    spaceId: row?.dataset.sidebarSpace,
  };
}

/** Note of an open tab id (the AI activity tab is a stub). */
export function tabNote(
  notes: Map<string, Note>,
  id: string,
): Note | undefined {
  return id === activityTabId ? activityTab : notes.get(id);
}

/**
 * UI state shared by the sidebar's parts: the search draft, drag and drop,
 * inline renames, tree open state and the context menu target. Created once by
 * `Sidebar` and read with `useSidebar()`.
 */
export function createSidebarState() {
  const app = useApp();

  const [query, setQuery] = createSignal("");
  const [draftOpen, setDraftOpen] = createSignal(true);
  const [treeOpen, setTreeOpen] = createSignal<Set<string>>(loadTreeOpen());
  const [draggedTab, setDraggedTab] = createSignal<string | null>(null);
  const [dropTarget, setDropTarget] = createSignal<string | null>(null);
  const [renamingId, setRenamingId] = createSignal<string | null>(null);
  const [renamingSpace, setRenamingSpace] = createSignal<string | null>(null);
  /** The narrow icon-rail layout is showing (collapsed, not hovered open). */
  const [railShown, setRailShown] = createSignal(false);
  const [context, setContext] = createSignal<ContextTarget>({});
  const [metaHeld, setMetaHeld] = createSignal(false);
  let searchInput: HTMLInputElement | undefined;

  // ------------------------------------------------------------- notes
  let lastOpenedBucket = -1;
  let lastToday = "";
  const sameTags = (a?: readonly string[], b?: readonly string[]) => {
    if (a === b) return true;
    const len = a?.length ?? 0;
    if (len !== (b?.length ?? 0)) return false;
    for (let i = 0; i < len; i++) if (a![i] !== b![i]) return false;
    return true;
  };
  const sameSidebarMeta = (a: Note, b: Note) =>
    a === b ||
    (a.id === b.id &&
      a.title === b.title &&
      a.kind === b.kind &&
      a.creationDate === b.creationDate &&
      a.oneNote === b.oneNote &&
      a.properties === b.properties &&
      sameTags(a.tags, b.tags) &&
      sameTags(a.ai?.tags, b.ai?.tags) &&
      isSameDay(a.updated, b.updated));

  const indexed = createMemo<IndexedNote[]>((prev) => {
    // Time tags depend on when notes were opened (bucket) and on today's date.
    const bucket = app.openedBucket();
    const day = app.today();
    const sorted = [...app.notes()].sort((a, b) => b.updated - a.updated);
    if (
      prev &&
      bucket === lastOpenedBucket &&
      day === lastToday &&
      prev.length === sorted.length &&
      prev.every((entry, i) => sameSidebarMeta(entry.item, sorted[i]!))
    ) {
      return prev;
    }
    lastOpenedBucket = bucket;
    lastToday = day;
    const structure = structuralTags(sorted);
    return sorted.map((item, index) => {
      const order = [...new Set(noteTags(item).map(normalizeTag))];
      return {
        item,
        order,
        structure: structure(index, order),
        tags: new Set(order),
      };
    });
  });

  // ------------------------------------------------------------ search
  const parsed = createMemo(() => parseTagQuery(query()));
  const draft = () => query().trim();
  const results = createMemo(() => {
    const { match } = parsed();
    return match ? indexed().filter(({ tags, item }) => match(tags, item)) : [];
  });
  const canSave = () =>
    !!draft() &&
    !!parsed().match &&
    !app.savedQueries().some(({ expression }) => expression === draft());
  const expectsOperand = () => !draft() || /[&|!(]$/.test(draft());
  const partial = () => {
    const term = query().match(/[^\s&|!()"#]+$/)?.[0] ?? "";
    return term &&
      !filterChoices().some(({ tag }) => tag.toLowerCase() === term.toLowerCase())
      ? term
      : "";
  };
  const filterChoices = createMemo(() => {
    const choices: Category[] = [...app.categories()];
    const seen = new Set(choices.map(item => normalizeTag(item.tag)));
    for (const def of propertyDefinitions()) {
      if (def.builtIn) continue;
      const terms = [`has:${def.key}`, `${def.key}:empty`];
      if (def.type === "array") terms.push(`${def.key}.length:>0`);
      if (def.type === "checkbox") terms.push(`${def.key}:true`, `${def.key}:false`);
      for (const tag of terms) {
        if (seen.has(tag)) continue;
        choices.push({ tag, icon: def.icon ?? "Search", color: "slate-500", automatic: true });
        seen.add(tag);
      }
    }
    return choices;
  });
  const suggestions = createMemo(() =>
    rankSearchItems(filterChoices(), searchTerms(partial()), ({ tag }) => tag),
  );

  // Saved queries keep their open state with the tree branches, so a query
  // like OneNote stays open across launches. They only run while open.
  const queryOpen = (expression: string) =>
    treeOpen().has(queryOpenKey(expression));
  function expandQuery(expression: string, open: boolean) {
    if (queryOpen(expression) !== open) toggleTree(queryOpenKey(expression), open);
  }

  function updateQuery(value: string) {
    setQuery(value);
    setDraftOpen(true);
    if (app.savedQueries().some(({ expression }) => expression === value.trim()))
      expandQuery(value.trim(), true);
    searchInput?.focus();
  }

  function insertTag(tag: string) {
    const term = tagQueryTerm(tag);
    const current = query();
    const part = partial();
    if (part) {
      const prefix = current.slice(0, -part.length).replace(/#$/, "");
      updateQuery(prefix + term);
    } else if (expectsOperand()) {
      updateQuery(current + term);
    } else if (parsed().match) {
      updateQuery(`(${draft()}) & ${term}`);
    }
  }

  function combineSaved(saved: string, operator: "&" | "|") {
    updateQuery(draft() ? `(${draft()}) ${operator} (${saved})` : saved);
  }

  function saveQuery() {
    const expression = draft();
    if (!expression) return;
    app.setSavedQueries((items) => [...items, { expression, name: expression }]);
    expandQuery(expression, true);
  }

  function focusSearch() {
    searchInput?.focus();
    searchInput?.select();
  }

  // -------------------------------------------------------------- trees
  function toggleTree(key: string, open: boolean) {
    setTreeOpen((previous) => {
      const next = new Set(previous);
      if (open) next.add(key);
      else next.delete(key);
      saveTreeOpen(next);
      return next;
    });
  }

  const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => {
    if (a.size !== b.size) return false;
    for (const item of a) if (!b.has(item)) return false;
    return true;
  };
  const folders = createMemo<FolderOverrides>((prev) => {
    const always = new Set<string>();
    const never = new Set<string>();
    const own = new Set<string>();
    for (const { tag, folder } of app.categories()) {
      if (folder === undefined) continue;
      own.add(normalizeTag(tag));
      (folder ? always : never).add(normalizeTag(tag));
    }
    // A data tag name's setting covers each of its values, unless a value
    // has its own.
    const byKey = app.dataTagSettingsByKey();
    if ([...byKey.values()].some(({ folder }) => folder !== undefined))
      for (const { tags } of indexed())
        for (const tag of tags) {
          if (own.has(tag)) continue;
          const folder = byKey.get(splitDataTag(tag)?.key ?? "")?.folder;
          if (folder !== undefined) (folder ? always : never).add(tag);
        }
    if (prev && sameSet(prev.always, always) && sameSet(prev.never, never)) {
      return prev;
    }
    return { always, never };
  });
  /**
   * Tag parents for tree queries: the ones set in tag settings first, then
   * notebook > group > section from synced OneNote pages. Kept stable while
   * the relations are unchanged.
   */
  let lastParentsKey = "";
  const tagParents = createMemo<TagParents>((prev) => {
    const own = new Map<string, string[]>();
    for (const { tag, parents } of app.categories())
      if (parents?.length) own.set(normalizeTag(tag), parents);
    const next = mergeParents(
      own,
      oneNoteParents(indexed().map(({ item }) => item.oneNote)),
    );
    const key = JSON.stringify([...next]);
    if (prev && key === lastParentsKey) return prev;
    lastParentsKey = key;
    return next;
  });

  /** The property a saved query is grouped by, if it still exists. */
  function groupedBy(expression: string) {
    const id = app
      .savedQueries()
      .find((item) => item.expression === expression)?.groupBy;
    return id ? propertyDefinitions().find((def) => def.id === id) : undefined;
  }
  function setGroupBy(expression: string, id: string | undefined) {
    app.setSavedQueries((items) =>
      items.map((item) =>
        item.expression === expression ? { ...item, groupBy: id } : item,
      ),
    );
    if (id) expandQuery(expression, true);
  }
  const viewKey = (expression: string, tree: boolean | undefined) => {
    const group = groupedBy(expression);
    return `${group ? `group=${group.id}` : tree ? "tree" : "list"}:${expression}`;
  };

  let lastIndexed: readonly IndexedNote[] | undefined;
  let lastFolders: FolderOverrides | undefined;
  let lastParents: TagParents | undefined;
  let lastDefinitions: unknown;
  /**
   * What each open saved query shows. A view is reused until the notes or
   * folder settings change, so opening one query doesn't rerun the others.
   */
  const queryViews = createMemo<Map<string, QueryView>>((prev) => {
    const notes = indexed();
    const overrides = folders();
    const parents = tagParents();
    const definitions = propertyDefinitions();
    const reuse =
      notes === lastIndexed &&
      overrides === lastFolders &&
      parents === lastParents &&
      definitions === lastDefinitions;
    lastIndexed = notes;
    lastFolders = overrides;
    lastParents = parents;
    lastDefinitions = definitions;
    const next = new Map<string, QueryView>();
    for (const { expression, tree } of app.savedQueries()) {
      if (!queryOpen(expression)) continue;
      const key = viewKey(expression, tree);
      const group = groupedBy(expression);
      const old = reuse ? prev?.get(key) : undefined;
      next.set(
        key,
        old ??
          (group
            ? groupedView(notes, expression, group)
            : queryView(notes, expression, overrides, tree, parents)),
      );
    }
    return next;
  });
  const emptyView = queryView([], "");
  /** What an open saved query shows; a grouped query is always a tree. */
  function savedView(expression: string, tree = false) {
    return queryViews().get(viewKey(expression, tree)) ?? emptyView;
  }
  const categoryByTag = createMemo(
    () => new Map(app.categories().map((item) => [normalizeTag(item.tag), item])),
  );
  function tagLook(node: TagTreeNode<Note>): BranchLook {
    const category: Category | undefined = categoryByTag().get(node.tag);
    return {
      label: dataTagText(category?.tag ?? node.tag, app.dataTagSettingsByKey()),
      icon: category ? tagIcons[category.icon] : Folder,
    };
  }
  /** A branch of a saved query's tree: its tag's look, then its source's. */
  function branchLook(expression: string, node: TagTreeNode<Note>): BranchLook {
    return { ...tagLook(node), ...savedView(expression, true).looks.get(node.key) };
  }
  /**
   * New note in a tree branch: a OneNote section uploads it there; any other
   * branch tags it with the branch's tags and what the query needs.
   */
  function newNoteIn(expression: string, node: TagTreeNode<Note>) {
    const look = branchLook(expression, node);
    if (look.section) return app.createInOneNote(look.section);
    const original = (tag: string) => categoryByTag().get(tag)?.tag ?? tag;
    app.createTagged(
      tagsMatching(expression, node.path).map(original),
      look.label,
      look.initial,
    );
  }
  /** The tree branch under a context menu row. */
  function branchNode(expression: string, branch: string) {
    const prefix = `${queryOpenKey(expression)}:`;
    if (!branch.startsWith(prefix)) return undefined;
    const key = branch.slice(prefix.length);
    let found: TagTreeNode<Note> | undefined;
    walkTagTree(savedView(expression, true).tree.children, (node) => {
      if (node.key === key) found = node;
    });
    return found;
  }

  // -------------------------------------------------------- drag & drop
  function endDrag() {
    setDraggedTab(null);
    setDropTarget(null);
  }
  function leaveDropTarget(event: DragEvent) {
    const current = event.currentTarget;
    if (
      current instanceof Node &&
      event.relatedTarget instanceof Node &&
      current.contains(event.relatedTarget)
    )
      return;
    setDropTarget(null);
  }

  return {
    query,
    setQuery,
    updateQuery,
    draftOpen,
    setDraftOpen,
    queryOpen,
    expandQuery,
    treeOpen,
    toggleTree,
    draggedTab,
    setDraggedTab,
    dropTarget,
    setDropTarget,
    renamingId,
    setRenamingId,
    renamingSpace,
    setRenamingSpace,
    railShown,
    setRailShown,
    context,
    setContext,
    metaHeld,
    setMetaHeld,
    setSearchInput: (element: HTMLInputElement) => {
      searchInput = element;
    },
    focusSearch,
    indexed,
    parsed,
    draft,
    results,
    canSave,
    expectsOperand,
    partial,
    suggestions,
    insertTag,
    combineSaved,
    saveQuery,
    folders,
    tagParents,
    savedView,
    groupedBy,
    setGroupBy,
    tagLook,
    branchLook,
    branchNode,
    newNoteIn,
    categoryByTag,
    endDrag,
    leaveDropTarget,
  };
}

export type SidebarState = ReturnType<typeof createSidebarState>;

export const SidebarContext = createContext<SidebarState>();
export const useSidebar = () => useContext(SidebarContext);
