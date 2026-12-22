import { readTags, tagSearchName } from "@nox/query/tags";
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
import { searchCustomQueries } from "@nox/query/customQueries";
import {
  currentQuerySyntaxVersion,
  customQuery,
  isLegacySavedQuery,
  upgradeSavedQuery,
  type SavedQuery,
} from "@nox/query/savedQueries";
import { hasBridge, nox } from "@nox/core/bridge";
import { withProp } from "@nox/core/properties";
import { queryPoints } from "@nox/query/points";
import {
  groupRankedNotes,
  type QueryPipelineResult,
  type ResultGroup,
} from "@nox/query/pipeline";
import { createSearchSession, type SearchSession } from "@nox/query/searchSession";
import { lastOpenedSignal } from "@nox/query/timeTags";
import {
  parseUnifiedQuery,
  withGroupModifier,
} from "@nox/query/unifiedQuery";
import {
  noteCreationDate,
  noteModified,
  noteTitle,
  type Note,
} from "@nox/core/notes";
import {
  normalizeTag,
  tagQueryTerm,
  valuesMatching,
} from "@nox/query/tagQuery";
import { tagIcons } from "@nox/property-types/look";
import { Folder } from "lucide";
import {
  arrangedIds,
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
import { useServices } from "@nox/core/extensions";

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

/** What a drop target does with a note dragged onto it. */
export type NoteDrop = {
  /** How the note would land there; `undefined` refuses it. */
  effect: (noteId: string) => "copy" | "move" | undefined;
  /** `copy` is true for a copy drop (Alt/Ctrl held, or copy-only targets). */
  run: (noteId: string, copy: boolean) => void;
  /**
   * `run` files the note right away and keeps its id, so it can be put in
   * place among the folder's notes at once. Off for uploads (OneNote), which
   * finish later and must not see the note change meanwhile.
   */
  arrange?: boolean;
};

/** The insertion line shown while dragging a note over a row. */
export type DropLine = { noteId: string; before: boolean };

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
  const services = useServices();

  // The search draft is the command palette's query: the sidebar has no
  // search field of its own, it opens the palette.
  const query = services.ui.paletteQuery;
  const setQuery = services.ui.setPaletteQuery;
  const [treeOpen, setTreeOpen] = createSignal<Set<string>>(loadTreeOpen());
  const [draggedQuery, setDraggedQuery] = createSignal<string | undefined>();
  const [draggedTab, setDraggedTab] = createSignal<string | null>(null);
  const [dropTarget, setDropTarget] = createSignal<string | null>(null);
  const [dropLine, setDropLine] = createSignal<DropLine | null>(null);
  const [renamingId, setRenamingId] = createSignal<string | null>(null);
  const [renamingSpace, setRenamingSpace] = createSignal<string | null>(null);
  /** The narrow icon-rail layout is showing (collapsed, not hovered open). */
  const [railShown, setRailShown] = createSignal(false);
  const [context, setContext] = createSignal<ContextTarget>({});
  const [metaHeld, setMetaHeld] = createSignal(false);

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
    const bucket = services.notes.openedBucket();
    const day = services.notes.today();
    const sorted = [...services.notes.all()].sort((a, b) => noteModified(b) - noteModified(a));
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
    const byId = new Map(services.notes.all().map(note => [note.id, note]));
    return indexed().map(entry => {
      const item = byId.get(entry.item.id);
      return item && item !== entry.item ? { ...entry, item } : entry;
    });
  });
  // ------------------------------------------------------------ search
  const draft = () => query().trim();
  const customMatches = createMemo(() =>
    searchCustomQueries(draft(), queryPoints.customQueries.items(), services.savedQueries.all()),
  );
  const exactCustom = () => customMatches().find((entry) => entry.exact);
  const [revealQuery, setRevealQuery] = createSignal<{ expression: string } | null>(null);
  function openCustom(folder: SavedQuery) {
    if (!services.savedQueries.all().some((item) => item.expression === folder.expression)) {
      services.savedQueries.update((items) => [...items, { ...folder }]);
    }
    expandQuery(folder.expression, true);
    setQuery("");
    services.ui.setPaletteOpen(false);
    setRevealQuery({ expression: folder.expression });
  }
  function canSaveExpression(expression: string): boolean {
    const trimmed = expression.trim();
    if (!trimmed) return false;
    const parsed = parseUnifiedQuery(trimmed, services.properties);
    if (!parsed.valid || parsed.commandMode) return false;
    return !services.savedQueries.all().some((item) => item.expression === trimmed);
  }

  // Saved queries keep their open state with the tree branches, so a query
  // like a synced source stays open across launches. They only run while open.
  const queryOpen = (expression: string) =>
    treeOpen().has(queryOpenKey(expression));
  function expandQuery(expression: string, open: boolean) {
    if (queryOpen(expression) !== open) toggleTree(queryOpenKey(expression), open);
  }

  /** Opens the command palette searching for `value`. */
  function updateQuery(value: string) {
    setQuery(value);
    services.ui.setPaletteOpen(true);
  }

  function insertTag(tag: string) {
    updateQuery(`#${tagQueryTerm(tag)} `);
  }

  function asUnifiedExpression(expression: string): string {
    const folder = services.savedQueries.all().find((item) => item.expression === expression);
    if (folder && isLegacySavedQuery(folder)) {
      return upgradeSavedQuery(folder, services.properties).expression;
    }
    return expression;
  }

  function loadSavedQuery(expression: string) {
    updateQuery(asUnifiedExpression(expression));
  }

  function saveQueryExpression(expression: string, name?: string): boolean {
    const trimmed = expression.trim();
    if (!canSaveExpression(trimmed)) return false;
    services.savedQueries.update((items) => [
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

  /** Opens the command palette with an empty search. */
  function focusSearch() {
    setQuery("");
    services.ui.setPaletteOpen(true);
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
    const folder = services.savedQueries
      .all()
      .find((item) => item.expression === expression);
    if (!folder) return undefined;
    if (!isLegacySavedQuery(folder)) {
      const firstGroup = parseUnifiedQuery(expression, services.properties).modifiers.groups[0];
      if (firstGroup) {
        return firstGroup.property ?? (firstGroup.field === "tag" ? services.properties.get("tags")?.property : undefined);
      }
    }
    const layout = folder.layout;
    return layout?.as === "groups" ? services.properties.get(layout.by)?.property : undefined;
  }
  function setGroupBy(expression: string, id: string | undefined) {
    const folder = services.savedQueries.all().find((item) => item.expression === expression);
    if (!folder) return;
    const prop = id ? services.properties.get(id)?.property : undefined;
    const hasModifier =
      !isLegacySavedQuery(folder) ||
      parseUnifiedQuery(expression, services.properties).modifiers.groups.length > 0;
    if (hasModifier) {
      const nextExpr = withGroupModifier(
        expression,
        services.properties,
        prop ? { field: prop.id === "tags" ? "tag" : prop.key } : null,
      );
      const wasOpen = queryOpen(expression);
      services.savedQueries.update((items) =>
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
    services.savedQueries.update((items) =>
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
      services.savedQueries
        .all()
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
            notes: services.notes.all,
            catalog: services.properties,
            semantic: hasBridge() ? nox.semantic : undefined,
            opened: () => {
              services.notes.openedBucket();
              return lastOpenedSignal();
            },
            today: services.notes.today,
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
    parsed: parseUnifiedQuery("", services.properties),
    eligible: [],
    results: [],
    totalUnique: 0,
    groups: [],
  };

  /** Unified pipeline result for an open ordinary saved query (preserving `match?.ref` and `ResultGroup`s). */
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
            services.properties,
          ),
        };
      }
    }
    return base;
  }

  /** Custom extension query views (e.g. OneNote notebook trees), independent of ordinary queries. */
  const customViews = createMemo<Map<string, QueryView>>(() => {
    const next = new Map<string, QueryView>();
    for (const folder of services.savedQueries.all()) {
      if (!queryOpen(folder.expression)) continue;
      const owner = customQuery(folder.expression);
      if (owner?.build) {
        next.set(folder.expression, owner.build(currentIndex(), services.properties));
      }
    }
    return next;
  });
  const emptyView: QueryView = { results: [], tree: emptyTree, looks: new Map() };
  /** What an open custom extension query shows. */
  function savedView(expression: string) {
    return customViews().get(expression) ?? emptyView;
  }

  /**
   * Put a note in the Path folder `segments`, and let synced sources with a
   * folder at the same path (a OneNote section) add it there too.
   */
  function fileInPath(noteId: string, segments: readonly string[]) {
    services.propertyActions.setProperty(noteId, "path", segments.join("/"));
    for (const decorator of queryPoints.treeDecorators.items()) decorator.dropOnPath?.(noteId, segments);
  }

  /**
   * A note dropped on a saved query's heading: an extension query's own
   * `onDrop`, otherwise the tags and properties the query needs to list it.
   */
  function queryDrop(expression: string): NoteDrop | undefined {
    const owner = customQuery(expression);
    if (owner) {
      const onDrop = owner.onDrop;
      if (!onDrop) return undefined;
      return {
        effect: (noteId) => (owner.dropEffect ? owner.dropEffect(noteId) : "copy"),
        run: (noteId, copy) => onDrop(noteId, copy),
      };
    }
    const folder = services.savedQueries.all().find((item) => item.expression === expression);
    const { tags, properties } = valuesMatching(expression, services.properties, {
      legacy: folder ? isLegacySavedQuery(folder) : false,
    });
    if (!tags.length && !Object.keys(properties).length) return undefined;
    const original = (tag: string) => services.tags.tagOptionsByName().get(tag)?.name ?? tag;
    return {
      effect: () => "copy",
      run: (noteId) => {
        for (const tag of tags) services.tags.tagNote(noteId, original(tag));
        for (const [id, value] of Object.entries(properties)) services.propertyActions.setProperty(noteId, id, value);
      },
      arrange: true,
    };
  }

  /** A note dropped on a query tree branch: the branch's own `drop`. */
  function branchDrop(look: BranchLook): NoteDrop | undefined {
    const drop = look.drop;
    if (!drop) return undefined;
    return {
      effect: (noteId) => (look.dropEffect ? look.dropEffect(noteId) : "copy"),
      run: (noteId, copy) => drop(noteId, copy),
    };
  }

  /** A note dropped on a unified `ResultGroup`. */
  function groupDrop(group: ResultGroup): NoteDrop | undefined {
    const action = groupDropAction(group);
    return action && { effect: () => "copy", run: (noteId) => action(noteId), arrange: true };
  }

  /**
   * Whether a saved query's folders list notes in their dragged order: an
   * extension query always, an ordinary one unless it says `sort:`.
   */
  function arrangeable(expression: string) {
    if (customQuery(expression)) return true;
    const parsed = parseUnifiedQuery(expression, services.properties, { legacy: true });
    return parsed.valid && !parsed.modifiers.sorts.length;
  }

  /**
   * Put `noteId` before or after `targetId` in a folder listing `ids`, by
   * renumbering the folder's notes (one save, only the notes that move).
   */
  function arrange(ids: readonly string[], noteId: string, targetId: string, before: boolean) {
    const order = new Map(arrangedIds(ids, noteId, targetId, before).map((id, index) => [id, index]));
    let changed = false;
    const next = services.notes.latest().map((note) => {
      const value = order.get(note.id);
      if (value === undefined) return note;
      const updated = withProp(note, "order", value);
      if (updated !== note) changed = true;
      return updated;
    });
    if (changed) services.notes.commit(next, "user");
  }

  /** Explicit drop handler for a unified `ResultGroup` (no composite-key prefix guessing). */
  function groupDropAction(group: ResultGroup): ((noteId: string) => void) | undefined {
    if (group.empty) return undefined;
    if (group.pathSegments?.length) {
      const segments = group.pathSegments;
      return (noteId) => fileInPath(noteId, segments);
    }
    if (group.tagName) {
      const tag = services.tags.tagOptionsByName().get(group.tagName)?.name ?? group.tagName;
      return (noteId) => services.tags.tagNote(noteId, tag);
    }
    if (group.propertyId && group.initial !== undefined) {
      const propId = group.propertyId;
      const value = group.initial;
      return (noteId) => services.propertyActions.setProperty(noteId, propId, value);
    }
    return undefined;
  }

  /** Create a new note inside a unified `ResultGroup`, inheriting all ancestor group defaults. */
  function newNoteInGroup(expression: string, group: ResultGroup) {
    const folder = services.savedQueries.all().find((item) => item.expression === expression);
    const legacy = folder ? isLegacySavedQuery(folder) : false;
    const { tags, properties } = valuesMatching(expression, services.properties, {
      tags: group.inheritedTags,
      properties: group.inheritedProperties,
      legacy,
    });
    const original = (tag: string) => services.tags.tagOptionsByName().get(tag)?.name ?? tag;
    services.notes.createTagged(
      tags.map(original),
      group.label,
      Object.keys(properties).length ? properties : undefined,
    );
  }
  function tagLook(node: QueryTreeNode<Note>): BranchLook {
    const category = services.tags.tagOptionsByName().get(node.tag);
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
      look.drop = (noteId) => fileInPath(noteId, node.path);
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
    const folder = services.savedQueries.all().find((item) => item.expression === expression);
    const legacy = folder ? isLegacySavedQuery(folder) : false;
    const inPath = node.path.length > 0 && (node.key === pathBranchKey(node.path) || node.key.startsWith("path:"));
    const { tags, properties } = valuesMatching(expression, services.properties, {
      tags: inPath ? [] : node.path,
      properties: look.initial,
      legacy,
    });
    const original = (tag: string) => services.tags.tagOptionsByName().get(tag)?.name ?? tag;
    const initial = inPath ? { ...properties, path: node.path.join("/") } : properties;
    services.notes.createTagged(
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
    setDropLine(null);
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
    setDropLine(null);
  }

  return {
    query,
    setQuery,
    updateQuery,
    queryOpen,
    expandQuery,
    treeOpen,
    toggleTree,
    draggedQuery,
    setDraggedQuery,
    queryDrop,
    branchDrop,
    groupDrop,
    draggedTab,
    setDraggedTab,
    dropTarget,
    setDropTarget,
    dropLine,
    setDropLine,
    arrangeable,
    arrange,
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
    focusSearch,
    indexed,
    draft,
    customMatches,
    exactCustom,
    openCustom,
    revealQuery,
    canSaveExpression,
    insertTag,
    loadSavedQuery,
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
