import { createContext, createMemo, createSignal, useContext } from "solid-js";
import type { OneNoteSectionTarget } from "../../onenote/types";
import { useApp } from "../app/context";
import { rankSearchItems, searchTerms } from "../fuzzySearch";
import { activityTab, activityTabId, type Note } from "../notes";
import { normalizeTag, noteTags, parseTagQuery, tagQueryTerm } from "../tagQuery";
import type { Category } from "../sidebarModel";
import { tagIcons } from "../sidebarModel";
import { Folder } from "lucide";
import type { TagTreeNode } from "../tagTree";
import {
  loadTreeOpen,
  oneNoteLooks,
  oneNoteRootKey,
  queryTree,
  saveTreeOpen,
  structuralTags,
  type BranchLook,
  type IndexedNote,
} from "./model";

/** What the pointer was over when a context menu opened. */
export type ContextTarget = {
  expression?: string;
  tag?: string;
  noteId?: string;
  treeBranch?: string;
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
  const [expandedQueries, setExpandedQueries] = createSignal<Set<string>>(
    new Set(),
  );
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
  const indexed = createMemo<IndexedNote[]>(() => {
    // Time tags depend on when notes were opened (bucket) and on today's date.
    app.openedBucket();
    app.today();
    const sorted = [...app.notes()].sort((a, b) => b.updated - a.updated);
    const structure = structuralTags(sorted);
    return sorted.map((item, index) => {
      const order = [...new Set(noteTags(item).map(normalizeTag))];
      return { item, structure: structure(index, order), tags: new Set(order) };
    });
  });

  // ------------------------------------------------------------ search
  const parsed = createMemo(() => parseTagQuery(query()));
  const draft = () => query().trim();
  const results = createMemo(() => {
    const { match } = parsed();
    return match ? indexed().filter(({ tags }) => match(tags)) : [];
  });
  const canSave = () =>
    !!draft() &&
    !!parsed().match &&
    !app.savedQueries().some(({ expression }) => expression === draft());
  const expectsOperand = () => !draft() || /[&|!(]$/.test(draft());
  const partial = () => {
    const term = query().match(/[^\s&|!()"#]+$/)?.[0] ?? "";
    return term &&
      !app.categories().some(({ tag }) => tag.toLowerCase() === term.toLowerCase())
      ? term
      : "";
  };
  const suggestions = createMemo(() =>
    rankSearchItems(app.categories(), searchTerms(partial()), ({ tag }) => tag),
  );

  function expandQuery(expression: string, open: boolean) {
    setExpandedQueries((items) => {
      const next = new Set(items);
      if (open) next.add(expression);
      else next.delete(expression);
      return next;
    });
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

  // OneNote is just the recursive query `onenote`, plus names, icons and
  // upload targets from the synced pages (see oneNoteLooks).
  const oneNote = createMemo(() => queryTree(indexed(), oneNoteRootKey));
  const oneNoteLook = createMemo(() => oneNoteLooks(oneNote().tree));
  const oneNoteSections = createMemo(() => {
    const map = new Map<string, OneNoteSectionTarget>();
    for (const [key, { section }] of oneNoteLook())
      if (section) map.set(`${oneNoteRootKey}:${key}`, section);
    return map;
  });
  const categoryByTag = createMemo(
    () => new Map(app.categories().map((item) => [normalizeTag(item.tag), item])),
  );
  function tagLook(node: TagTreeNode<Note>): BranchLook {
    const category: Category | undefined = categoryByTag().get(node.tag);
    return {
      label: category?.tag ?? node.tag,
      icon: category ? tagIcons[category.icon] : Folder,
    };
  }
  function oneNoteBranchLook(node: TagTreeNode<Note>): BranchLook {
    return { ...tagLook(node), ...oneNoteLook().get(node.key) };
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
    expandedQueries,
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
    oneNote,
    oneNoteSections,
    tagLook,
    oneNoteBranchLook,
    categoryByTag,
    endDrag,
    leaveDropTarget,
  };
}

export type SidebarState = ReturnType<typeof createSidebarState>;

export const SidebarContext = createContext<SidebarState>();
export const useSidebar = () => useContext(SidebarContext);
