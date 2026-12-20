import { readTags, tagSearchName } from "@itonox/query/tags";
import { isSameDay } from "date-fns";
import {
  createContext,
  createEffect,
  createMemo,
  createRoot,
  createSignal,
  getOwner,
  onCleanup,
  runWithOwner,
  useContext,
} from "solid-js";
import { searchCustomQueries } from "@itonox/query/customQueries";
import {
  currentQuerySyntaxVersion,
  customQuery,
  isLegacySavedQuery,
  upgradeSavedQuery,
  type SavedQuery,
} from "@itonox/query/savedQueries";
import { hasBridge, itonox } from "@itonox/core/bridge";
import { useApp } from "@itonox/core/context";
import { queryPoints } from "@itonox/query/points";
import {
  groupRankedNotes,
  type QueryPipelineResult,
  type ResultGroup,
} from "@itonox/query/pipeline";
import { createSearchSession, type SearchSession } from "@itonox/query/searchSession";
import { lastOpenedSignal } from "@itonox/query/timeTags";
import {
  parseUnifiedQuery,
  withGroupModifier,
  withSortModifier,
  type DateBucket,
} from "@itonox/query/unifiedQuery";
import type { SortDirection } from "@itonox/query/sorting";
import {
  noteCreationDate,
  noteModified,
  noteTitle,
  type Note,
} from "@itonox/core/notes";
import {
  normalizeTag,
  tagQueryTerm,
  valuesMatching,
} from "@itonox/query/tagQuery";
import { tagIcons } from "@itonox/property-types/look";
import { Folder } from "lucide";
import {
  emptyTree,
  loadTreeOpen,
  pathBranchKey,
  queryOpenKey,
  type QueryTreeNode,
  saveTreeOpen,
  type BranchLook,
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
  const [draggedQuery, setDraggedQuery] = createSignal<string | undefined>();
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
  const sameSidebarMeta = (a: Note, b: Note) =>
    a === b ||
    (a.id === b.id &&
      noteTitle(a) === noteTitle(b) &&
      a.properties.kind === b.properties.kind &&
      noteCreationDate(a) === noteCreationDate(b) &&
      a.properties === b.properties &&
      isSameDay(noteModified(a), noteModified(b)));

  const indexed = createMemo<IndexedNote[]>((prev) => {
    // `modified:` and `opened:` terms depend on when notes were opened
    // (bucket) and on today's date.
    const bucket = app.openedBucket();
    const day = app.today();
    const sorted = [...app.notes()].sort((a, b) => noteModified(b) - noteModified(a));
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
    return sorted.map((item) => ({
      item,
      tags: new Set(readTags(item).map(normalizeTag)),
    }));
  });

  // The structural index deliberately ignores edits within the same day.
  // Derived readers (e.g. attachments and AI status) need the latest content.
  const currentIndex = createMemo(() => {
    const byId = new Map(app.notes().map(note => [note.id, note]));
    return indexed().map(entry => {
      const item = byId.get(entry.item.id);
      return item && item !== entry.item ? { ...entry, item } : entry;
    });
  });
  // ------------------------------------------------------------ search
  const searchSession = createSearchSession({
    query,
    notes: app.notes,
    catalog: app.properties,
    semantic: hasBridge() ? itonox.semantic : undefined,
    opened: () => {
      app.openedBucket();
      return lastOpenedSignal();
    },
    today: app.today,
  });
  const unifiedParsed = searchSession.parsed;
  const pipeline = searchSession.pipeline;
  const draft = () => query().trim();
  const customMatches = createMemo(() =>
    searchCustomQueries(draft(), queryPoints.customQueries.items(), app.savedQueries()),
  );
  const exactCustom = () => customMatches().find((entry) => entry.exact);
  const [revealQuery, setRevealQuery] = createSignal<{ expression: string } | null>(null);
  function openCustom(folder: SavedQuery) {
    if (!app.savedQueries().some((item) => item.expression === folder.expression)) {
      app.setSavedQueries((items) => [...items, { ...folder }]);
    }
    expandQuery(folder.expression, true);
    setQuery("");
    setRevealQuery({ expression: folder.expression });
  }
  function canSaveExpression(expression: string): boolean {
    const trimmed = expression.trim();
    if (!trimmed) return false;
    const parsed = parseUnifiedQuery(trimmed, app.properties);
    if (!parsed.valid || parsed.commandMode) return false;
    return !app.savedQueries().some((item) => item.expression === trimmed);
  }
  const canSave = () => !exactCustom() && canSaveExpression(draft());

  // Saved queries keep their open state with the tree branches, so a query
  // like a synced source stays open across launches. They only run while open.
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
    const term = `#${tagQueryTerm(tag)}`;
    const current = draft();
    updateQuery(current ? `${current} ${term}` : term);
  }

  function setDraftSort(sort: { field: string; direction?: SortDirection } | null) {
    updateQuery(withSortModifier(query(), app.properties, sort));
  }

  function setDraftGroup(group: { field: string; bucket?: DateBucket } | null) {
    updateQuery(withGroupModifier(query(), app.properties, group));
  }

  function asUnifiedExpression(expression: string): string {
    const folder = app.savedQueries().find((item) => item.expression === expression);
    if (folder && isLegacySavedQuery(folder)) {
      return upgradeSavedQuery(folder, app.properties).expression;
    }
    return expression;
  }

  function loadSavedQuery(expression: string) {
    updateQuery(asUnifiedExpression(expression));
  }

  function combineSaved(saved: string, operator: "&" | "|") {
    const op = operator === "&" ? "&&" : "||";
    const unified = asUnifiedExpression(saved);
    updateQuery(draft() ? `(${draft()}) ${op} (${unified})` : unified);
  }

  function saveQueryExpression(expression: string, name?: string): boolean {
    const trimmed = expression.trim();
    if (!canSaveExpression(trimmed)) return false;
    app.setSavedQueries((items) => [
      ...items,
      {
        id: crypto.randomUUID(),
        expression: trimmed,
        name: name?.trim() || trimmed,
        syntaxVersion: currentQuerySyntaxVersion,
        layout: { as: "list" },
      },
    ]);
    expandQuery(trimmed, true);
    return true;
  }

  function saveQuery(name?: string) {
    if (!exactCustom()) saveQueryExpression(draft(), name);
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

  /** The property a saved query is grouped by, if it still exists. */
  function groupedBy(expression: string) {
    const folder = app
      .savedQueries()
      .find((item) => item.expression === expression);
    if (!folder) return undefined;
    if (!isLegacySavedQuery(folder)) {
      const firstGroup = parseUnifiedQuery(expression, app.properties).modifiers.groups[0];
      if (firstGroup) {
        return firstGroup.property ?? (firstGroup.field === "tag" ? app.properties.get("tags")?.property : undefined);
      }
    }
    const layout = folder.layout;
    return layout?.as === "groups" ? app.properties.get(layout.by)?.property : undefined;
  }
  function setGroupBy(expression: string, id: string | undefined) {
    const folder = app.savedQueries().find((item) => item.expression === expression);
    if (!folder) return;
    const prop = id ? app.properties.get(id)?.property : undefined;
    const hasModifier =
      !isLegacySavedQuery(folder) ||
      parseUnifiedQuery(expression, app.properties).modifiers.groups.length > 0;
    if (hasModifier) {
      const nextExpr = withGroupModifier(
        expression,
        app.properties,
        prop ? { field: prop.id === "tags" ? "tag" : prop.key } : null,
      );
      const wasOpen = queryOpen(expression);
      app.setSavedQueries((items) =>
        items.map((item) =>
          item.expression === expression
            ? {
                ...item,
                expression: nextExpr,
                syntaxVersion: currentQuerySyntaxVersion,
                layout: { as: "list" },
              }
            : item,
        ),
      );
      if (wasOpen || id) expandQuery(nextExpr, true);
      return;
    }
    app.setSavedQueries((items) =>
      items.map((item) =>
        item.expression === expression
          ? { ...item, layout: id ? { as: "groups", by: id } : { as: "list" } }
          : item,
      ),
    );
    if (id) expandQuery(expression, true);
  }
  const viewKey = (expression: string) => {
    const group = groupedBy(expression);
    return `${group ? `group=${group.id}` : "list"}:${expression}`;
  };

  // Lifecycle-scoped `createSearchSession` instances for open ordinary saved folders.
  // Each open folder runs the exact same query/semantic/sort/group pipeline as the draft
  // and Cmd+K, and disposes cleanly when closed or removed.
  type ManagedSession = { session: SearchSession; dispose: () => void };
  const [savedSessions, setSavedSessions] = createSignal<Map<string, ManagedSession>>(
    new Map(),
  );

  // Effect callbacks run without an owner, so each folder's root is created
  // under the sidebar's owner; it is still disposed by hand below.
  const owner = getOwner();
  createEffect(
    () =>
      app
        .savedQueries()
        .filter((folder) => queryOpen(folder.expression) && !customQuery(folder.expression))
        .map((folder) => ({
          expression: folder.expression,
          legacy: isLegacySavedQuery(folder),
        })),
    (openOrdinary) => {
      const wanted = new Map(openOrdinary.map((entry) => [entry.expression, entry]));
      const current = savedSessions();
      let changed = false;
      const next = new Map(current);

      for (const [expr, managed] of current) {
        if (!wanted.has(expr)) {
          managed.dispose();
          next.delete(expr);
          changed = true;
        }
      }

      for (const [expr, entry] of wanted) {
        if (next.has(expr)) continue;
        const managed = runWithOwner(owner, () => createRoot((dispose) => {
          const session = createSearchSession({
            query: () => expr,
            notes: app.notes,
            catalog: app.properties,
            semantic: hasBridge() ? itonox.semantic : undefined,
            opened: () => {
              app.openedBucket();
              return lastOpenedSignal();
            },
            today: app.today,
            parseOptions: () => ({ legacy: entry.legacy }),
            debounceMs: 0,
          });
          return { session, dispose };
        }));
        next.set(expr, managed);
        changed = true;
      }

      if (changed) setSavedSessions(next);
    },
  );

  onCleanup(() => {
    for (const managed of savedSessions().values()) managed.dispose();
  });

  const emptyPipeline: QueryPipelineResult = {
    parsed: parseUnifiedQuery("", app.properties),
    eligible: [],
    results: [],
    totalUnique: 0,
    groups: [],
  };

  /** Unified pipeline result for an open ordinary saved query (preserving `match?.id` and `ResultGroup`s). */
  function savedPipeline(expression: string): QueryPipelineResult {
    const managed = savedSessions().get(expression);
    if (!managed) return emptyPipeline;
    const base = managed.session.pipeline();
    // Carry over legacy `layout: { as: "groups", by }` when the expression has no `group:` directive.
    if (base.groups.length === 0) {
      const legacyGroup = groupedBy(expression);
      if (legacyGroup) {
        const field = legacyGroup.id === "tags" ? "tag" : legacyGroup.key;
        return {
          ...base,
          groups: groupRankedNotes(
            base.results,
            [{ field, property: legacyGroup, range: { start: 0, end: 0 } }],
            app.properties,
          ),
        };
      }
    }
    return base;
  }

  /** Custom extension query views (e.g. OneNote notebook trees), independent of ordinary queries. */
  const customViews = createMemo<Map<string, QueryView>>(() => {
    const next = new Map<string, QueryView>();
    for (const folder of app.savedQueries()) {
      if (!queryOpen(folder.expression)) continue;
      const owner = customQuery(folder.expression);
      if (owner?.build) {
        next.set(folder.expression, owner.build(currentIndex(), app.properties));
      }
    }
    return next;
  });
  const emptyView: QueryView = { results: [], tree: emptyTree, looks: new Map() };
  /** What an open custom extension query shows. */
  function savedView(expression: string) {
    return customViews().get(expression) ?? emptyView;
  }

  /** Explicit drop handler for a unified `ResultGroup` (no composite-key prefix guessing). */
  function groupDropAction(group: ResultGroup): ((noteId: string) => void) | undefined {
    if (group.empty) return undefined;
    if (group.pathSegments?.length) {
      const dest = group.pathSegments.join("/");
      return (noteId) => app.setProperty(noteId, "path", dest);
    }
    if (group.tagName) {
      const tag = app.tagOptionsByName().get(group.tagName)?.name ?? group.tagName;
      return (noteId) => app.tagNote(noteId, tag);
    }
    if (group.propertyId && group.initial !== undefined) {
      const propId = group.propertyId;
      const value = group.initial;
      return (noteId) => app.setProperty(noteId, propId, value);
    }
    return undefined;
  }

  /** Create a new note inside a unified `ResultGroup`, inheriting all ancestor group defaults. */
  function newNoteInGroup(expression: string, group: ResultGroup) {
    const folder = app.savedQueries().find((item) => item.expression === expression);
    const legacy = folder ? isLegacySavedQuery(folder) : false;
    const { tags, properties } = valuesMatching(expression, app.properties, {
      tags: group.inheritedTags,
      properties: group.inheritedProperties,
      legacy,
    });
    const original = (tag: string) => app.tagOptionsByName().get(tag)?.name ?? tag;
    app.createTagged(
      tags.map(original),
      group.label,
      Object.keys(properties).length ? properties : undefined,
    );
  }
  function tagLook(node: QueryTreeNode<Note>): BranchLook {
    const category = app.tagOptionsByName().get(node.tag);
    return {
      label: category?.name ?? node.tag,
      icon: category ? tagIcons[category.icon] : Folder,
    };
  }
  /** A branch of a saved query's tree: its tag's look, then its source's or path's. */
  function branchLook(expression: string, node: QueryTreeNode<Note>): BranchLook {
    const look = { ...tagLook(node), ...savedView(expression).looks.get(node.key) };
    // A folder of the Path property takes notes dropped on it (only when it has a real path).
    if (
      !customQuery(expression) &&
      node.key.startsWith("path:") &&
      node.path.length > 0 &&
      !look.drop
    )
      look.drop = (noteId) => app.setProperty(noteId, "path", node.path.join("/"));
    return look;
  }
  /**
   * New note in a tree branch: a branch with its own `create` (a synced
   * section) makes it; a path branch sets the note's Path to the branch;
   * any other branch tags it with the branch's tags. Either way the note
   * gets what the query needs.
   */
  function newNoteIn(expression: string, node: QueryTreeNode<Note>) {
    const look = branchLook(expression, node);
    if (look.create) return look.create();
    const folder = app.savedQueries().find((item) => item.expression === expression);
    const legacy = folder ? isLegacySavedQuery(folder) : false;
    const inPath = node.path.length > 0 && (node.key === pathBranchKey(node.path) || node.key.startsWith("path:"));
    const { tags, properties } = valuesMatching(expression, app.properties, {
      tags: inPath ? [] : node.path,
      properties: look.initial,
      legacy,
    });
    const original = (tag: string) => app.tagOptionsByName().get(tag)?.name ?? tag;
    const initial = inPath ? { ...properties, path: node.path.join("/") } : properties;
    app.createTagged(
      tags.map(original),
      look.label,
      Object.keys(initial).length ? initial : undefined,
    );
  }
  /** The tree branch under a context menu row. */
  function branchNode(expression: string, branch: string) {
    const prefix = `${queryOpenKey(expression)}:`;
    if (!branch.startsWith(prefix)) return undefined;
    const key = branch.slice(prefix.length);
    const find = (nodes: QueryTreeNode<Note>[]): QueryTreeNode<Note> | undefined => {
      for (const node of nodes) {
        if (node.key === key) return node;
        const inner = find(node.children);
        if (inner) return inner;
      }
    };
    return find(savedView(expression).tree.children);
  }

  // -------------------------------------------------------- drag & drop
  function endDrag() {
    setDraggedQuery(undefined);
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
    draggedQuery,
    setDraggedQuery,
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
    unifiedParsed,
    pipeline,
    semanticPending: searchSession.semanticPending,
    draft,
    customMatches,
    exactCustom,
    openCustom,
    revealQuery,
    canSave,
    canSaveExpression,
    insertTag,
    setDraftSort,
    setDraftGroup,
    loadSavedQuery,
    combineSaved,
    saveQuery,
    saveQueryExpression,
    savedPipeline,
    savedView,
    groupedBy,
    setGroupBy,
    groupDropAction,
    newNoteInGroup,
    tagLook,
    branchLook,
    branchNode,
    newNoteIn,
    endDrag,
    leaveDropTarget,
  };
}

export type SidebarState = ReturnType<typeof createSidebarState>;

export const SidebarContext = createContext<SidebarState>();
export const useSidebar = () => useContext(SidebarContext);
