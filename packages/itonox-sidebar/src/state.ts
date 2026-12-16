import { readTags, tagSearchName } from "@itonox/query/tags";
import { isSameDay } from "date-fns";
import { createContext, createEffect, createMemo, createSignal, useContext } from "solid-js";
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
import { runQueryPipeline, type ResultGroup } from "@itonox/query/pipeline";
import { createSearchSession } from "@itonox/query/searchSession";
import type { SemanticHit } from "@itonox/query/semantic";
import { semanticVersionSignal } from "@itonox/query/semanticIndex";
import { lastOpenedSignal, type LastOpened } from "@itonox/query/timeTags";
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
  groupedView,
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
  const results = createMemo<IndexedNote[]>(() =>
    pipeline().results.map(({ note }) => ({
      item: note,
      tags: new Set(readTags(note).map(normalizeTag)),
    })),
  );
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
  const canSave = () =>
    !exactCustom() &&
    !!draft() &&
    unifiedParsed().valid &&
    !unifiedParsed().commandMode &&
    !app.savedQueries().some(({ expression }) => expression === draft());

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

  function saveQuery(name?: string) {
    const expression = draft();
    if (!expression || !unifiedParsed().valid) return;
    app.setSavedQueries((items) => [
      ...items,
      {
        id: crypto.randomUUID(),
        expression,
        name: name?.trim() || expression,
        syntaxVersion: currentQuerySyntaxVersion,
        layout: { as: "list" },
      },
    ]);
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

  // Async semantic hits cache for open saved queries containing free text.
  const [savedSemanticHits, setSavedSemanticHits] = createSignal<
    Map<string, SemanticHit[]>
  >(new Map());
  const inFlightSavedSemantic = new Set<string>();

  createEffect(
    () => {
      if (!hasBridge() || !itonox.semantic) return [];
      const version = semanticVersionSignal();
      const notes = currentIndex();
      const tasks: { cacheKey: string; text: string; eligibleIds: string[] }[] = [];
      for (const folder of app.savedQueries()) {
        if (!queryOpen(folder.expression) || customQuery(folder.expression)) continue;
        const legacy = isLegacySavedQuery(folder);
        const parsedSaved = parseUnifiedQuery(folder.expression, app.properties, { legacy });
        const text = parsedSaved.text.trim();
        if (!parsedSaved.valid || text.length < 3) continue;
        const eligibleIds = (
          parsedSaved.hasStructuredFilter
            ? notes.filter(({ item, tags }) => parsedSaved.match(item, tags))
            : notes
        )
          .map(({ item }) => item.id)
          .sort();
        if (!eligibleIds.length) continue;
        const cacheKey = `${version}\0${text}\0${eligibleIds.join(",")}`;
        if (!savedSemanticHits().has(cacheKey) && !inFlightSavedSemantic.has(cacheKey)) {
          tasks.push({ cacheKey, text, eligibleIds });
        }
      }
      return tasks;
    },
    (tasks) => {
      if (!tasks.length || !hasBridge() || !itonox.semantic) return;
      for (const { cacheKey, text, eligibleIds } of tasks) {
        inFlightSavedSemantic.add(cacheKey);
        void itonox.semantic
          .search(text, { eligibleIds, limit: 50 })
          .then((hits) => {
            setSavedSemanticHits((prev) => {
              const next = new Map(prev);
              next.set(cacheKey, hits);
              return next;
            });
          })
          .catch(() => {})
          .finally(() => {
            inFlightSavedSemantic.delete(cacheKey);
          });
      }
    },
  );

  let lastIndexed: readonly IndexedNote[] | undefined;
  let lastDefinitions: unknown;
  let lastOpenedRef: LastOpened | undefined;
  let lastSemanticMap: Map<string, SemanticHit[]> | undefined;
  function resultGroupsToView(
    groups: readonly ResultGroup[],
    rankedNotes: readonly { note: Note }[],
  ): QueryView {
    const looks = new Map<string, BranchLook>();
    const toNodes = (list: readonly ResultGroup[]): QueryTreeNode<Note>[] =>
      list.map((g) => {
        const children = toNodes(g.groups);
        const items = g.items.map((r) => r.note);
        const all = [
          ...items,
          ...children.flatMap((c) => c.all),
        ];
        const tag = g.tagName ?? "";
        const path = g.pathSegments ?? (tag ? [tag] : []);
        looks.set(g.key, {
          label: g.label,
          icon: Folder,
          ...(!tag &&
            g.propertyId &&
            g.initial !== undefined && {
              initial: { [g.propertyId]: g.initial },
            }),
        });
        return {
          key: g.key,
          tag,
          path,
          children,
          items,
          all,
        };
      });
    return {
      results: rankedNotes.map(({ note }) => ({
        item: note,
        tags: new Set(readTags(note).map(normalizeTag)),
      })),
      tree: { children: toNodes(groups), items: [] },
      looks,
    };
  }

  /**
   * What each open saved query shows. A view is reused until the notes,
   * property definitions, opened timestamps (for opened sorts), or semantic
   * hits change.
   */
  const queryViews = createMemo<Map<string, QueryView>>((prev) => {
    const notes = indexed();
    const definitions = app.properties.all();
    const opened = lastOpenedSignal();
    const semanticMap = savedSemanticHits();
    const semanticVer = semanticVersionSignal();
    app.openedBucket();
    app.today();
    const sameOpened = opened === lastOpenedRef;
    const sameSemantic = semanticMap === lastSemanticMap;
    const reuse =
      notes === lastIndexed &&
      definitions === lastDefinitions;
    lastIndexed = notes;
    lastDefinitions = definitions;
    lastOpenedRef = opened;
    lastSemanticMap = semanticMap;
    const next = new Map<string, QueryView>();
    for (const folder of app.savedQueries()) {
      const { expression } = folder;
      if (!queryOpen(expression)) continue;
      const owner = customQuery(expression);
      const key = viewKey(expression);
      if (owner) {
        if (owner.build) next.set(key, owner.build(currentIndex(), app.properties));
        continue;
      }
      const legacy = isLegacySavedQuery(folder);
      const group = groupedBy(expression);
      const parsedSaved = parseUnifiedQuery(expression, app.properties, { legacy });
      const usesOpened =
        parsedSaved.modifiers.sorts.some((s) => s.field === "opened") ||
        (!parsedSaved.hasStructuredFilter && !parsedSaved.textTerms.length && !parsedSaved.modifiers.sorts.length);
      const hasText = parsedSaved.text.trim().length >= 3;
      const dynamic =
        (group && app.properties.get(group.id)?.read) ||
        parsedSaved.hasDerivedFilter ||
        (usesOpened && !sameOpened) ||
        (hasText && !sameSemantic);
      const entries = dynamic ? currentIndex() : notes;
      const old = reuse && !dynamic ? prev?.get(key) : undefined;
      if (old) {
        next.set(key, old);
        continue;
      }
      let semanticHits: SemanticHit[] | undefined;
      if (hasText && semanticMap.size) {
        const eligibleIds = (
          parsedSaved.hasStructuredFilter
            ? entries.filter(({ item, tags }) => parsedSaved.match(item, tags))
            : entries
        )
          .map(({ item }) => item.id)
          .sort();
        const cacheKey = `${semanticVer}\0${parsedSaved.text.trim()}\0${eligibleIds.join(",")}`;
        semanticHits = semanticMap.get(cacheKey);
      }
      const pipe = runQueryPipeline({
        notes: entries.map((e) => e.item),
        parsed: parsedSaved,
        catalog: app.properties,
        semanticHits,
        opened,
      });
      if (pipe.groups.length > 0) {
        next.set(key, resultGroupsToView(pipe.groups, pipe.results));
      } else if (group) {
        next.set(
          key,
          groupedView(
            pipe.results.map(({ note }) => ({
              item: note,
              tags: new Set(readTags(note).map(normalizeTag)),
            })),
            "",
            group,
            app.properties,
          ),
        );
      } else {
        next.set(key, {
          results: pipe.results.map(({ note }) => ({
            item: note,
            tags: new Set(readTags(note).map(normalizeTag)),
          })),
          tree: { children: [], items: pipe.results.map((r) => r.note) },
          looks: new Map(),
        });
      }
    }
    return next;
  });
  const emptyView: QueryView = { results: [], tree: emptyTree, looks: new Map() };
  /** What an open saved query shows; a grouped query is always a tree. */
  function savedView(expression: string) {
    return queryViews().get(viewKey(expression)) ?? emptyView;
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
    results,
    customMatches,
    exactCustom,
    openCustom,
    revealQuery,
    canSave,
    insertTag,
    setDraftSort,
    setDraftGroup,
    loadSavedQuery,
    combineSaved,
    saveQuery,
    savedView,
    groupedBy,
    setGroupBy,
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
