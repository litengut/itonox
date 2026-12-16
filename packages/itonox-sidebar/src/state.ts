import { readTags, tagSearchName } from "@itonox/query/tags";
import { isSameDay } from "date-fns";
import { createContext, createMemo, createSignal, useContext } from "solid-js";
import { searchCustomQueries } from "@itonox/query/customQueries";
import {
  currentQuerySyntaxVersion,
  customQuery,
  isLegacySavedQuery,
  type SavedQuery,
} from "@itonox/query/savedQueries";
import { hasBridge, itonox } from "@itonox/core/bridge";
import { useApp } from "@itonox/core/context";
import { queryPoints } from "@itonox/query/points";
import { rankSearchItems, searchTerms } from "@itonox/query/fuzzySearch";
import { runQueryPipeline, type ResultGroup } from "@itonox/query/pipeline";
import { createSearchSession } from "@itonox/query/searchSession";
import { lastOpenedSignal, timeBuckets } from "@itonox/query/timeTags";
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
import { propertyEquality } from "@itonox/properties/optionUsage";
import { optionsOf } from "@itonox/core/properties";
import {
  normalizeTag,
  parseTagQuery,
  tagQueryTerm,
  valuesMatching,
} from "@itonox/query/tagQuery";
import { TagColor, TagIcon } from "@itonox/property-types/look";
import { findTagIcon, tagIcons } from "@itonox/property-types/look";
import { Folder } from "lucide";
import {
  groupedView,
  loadTreeOpen,
  pathBranchKey,
  queryOpenKey,
  type QueryTreeNode,
  queryView,
  saveTreeOpen,
  type BranchLook,
  type IndexedNote,
  type QueryView,
} from "./model";

/** What the pointer was over when a context menu opened. */
/** A tag or property filter offered as a chip under the search box. */
export type FilterChoice = {
  tag: string;
  color: TagColor;
  icon: TagIcon;
  /** Property filters are not tags: they cannot be dropped on or tagged. */
  term?: boolean;
};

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
  const usesDerived = (query: ReturnType<typeof parseTagQuery>) =>
    query.atoms.some(atom => atom.operator || (atom.property && app.properties.get(atom.property.property.id)?.read));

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
  const parsed = createMemo(() => parseTagQuery(query(), app.properties));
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
  const expectsOperand = () => !draft() || /[&|!(]$/.test(draft());
  const partial = () => {
    const term = query().match(/[^\s&|!()"]+$/)?.[0] ?? "";
    const stripped = term.replace(/^#/, "");
    return stripped &&
      !filterChoices().some(({ tag }) => tag.toLowerCase() === stripped.toLowerCase())
      ? stripped
      : "";
  };
  const filterChoices = createMemo(() => {
    const choices: FilterChoice[] = app
      .tagOptions()
      .map(({ name, color, icon }) => ({ tag: name, color, icon }));
    const seen = new Set(choices.map(item => normalizeTag(item.tag)));
    for (const operator of queryPoints.operators.items()) {
      for (const value of operator.suggest?.() ?? []) {
        const tag = `${operator.prefix}:${value}`;
        const key = normalizeTag(tag);
        if (seen.has(key)) continue;
        choices.push({ tag, icon: "Search", color: "slate-500", term: true });
        seen.add(key);
      }
    }
    for (const { property: def } of app.properties.visible()) {
      if (def.id === "tags") continue;
      const terms = def.type.id === "datetime"
        ? timeBuckets.map(bucket => `${def.key}:${bucket}`)
        : [`has:${def.key}`, `${def.key}:empty`];
      for (const option of optionsOf(def.type)) terms.push(propertyEquality(def.key, option.name));
      if (def.type.id === "list") terms.push(`${def.key}.length:>0`);
      if (def.type.id === "checkbox") terms.push(`${def.key}:true`, `${def.key}:false`);
      for (const tag of terms) {
        if (seen.has(tag)) continue;
        choices.push({ tag, icon: findTagIcon(def.icon) ?? "Search", color: "slate-500", term: true });
        seen.add(tag);
      }
    }
    return choices;
  });
  const suggestions = createMemo(() =>
    rankSearchItems(filterChoices(), searchTerms(partial()), ({ tag }) => tag),
  );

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

  function insertTag(tag: string, property = false) {
    const term = property ? tag : `#${tagQueryTerm(tag)}`;
    const current = query();
    const part = partial();
    if (part) {
      const prefix = current.slice(0, -part.length).replace(/#$/, "");
      updateQuery(prefix + term);
    } else if (expectsOperand()) {
      updateQuery(current + term);
    } else if (unifiedParsed().valid) {
      updateQuery(`${draft()} ${term}`);
    }
  }

  function setDraftSort(sort: { field: string; direction?: SortDirection } | null) {
    updateQuery(withSortModifier(query(), app.properties, sort));
  }

  function setDraftGroup(group: { field: string; bucket?: DateBucket } | null) {
    updateQuery(withGroupModifier(query(), app.properties, group));
  }

  function combineSaved(saved: string, operator: "&" | "|") {
    const op = operator === "&" ? "&&" : "||";
    updateQuery(draft() ? `(${draft()}) ${op} (${saved})` : saved);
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
    const layout = app
      .savedQueries()
      .find((item) => item.expression === expression)?.layout;
    return layout?.as === "groups" ? app.properties.get(layout.by)?.property : undefined;
  }
  function setGroupBy(expression: string, id: string | undefined) {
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

  let lastIndexed: readonly IndexedNote[] | undefined;
  let lastDefinitions: unknown;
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
        looks.set(g.key, {
          label: g.label,
          icon: Folder,
        });
        return {
          key: g.key,
          tag: "",
          path: [],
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
   * What each open saved query shows. A view is reused until the notes or
   * property definitions change, so opening one query doesn't rerun the others.
   */
  const queryViews = createMemo<Map<string, QueryView>>((prev) => {
    const notes = indexed();
    const definitions = app.properties.all();
    const opened = lastOpenedSignal();
    app.openedBucket();
    app.today();
    const reuse =
      notes === lastIndexed &&
      definitions === lastDefinitions;
    lastIndexed = notes;
    lastDefinitions = definitions;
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
      if (!legacy) {
        const parsedSaved = parseUnifiedQuery(expression, app.properties);
        const entries = parsedSaved.hasDerivedFilter ? currentIndex() : notes;
        const pipe = runQueryPipeline({
          notes: entries.map((e) => e.item),
          parsed: parsedSaved,
          catalog: app.properties,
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
        continue;
      }
      // Virtual values can change without any note or definition changing.
      const dynamic = (group && app.properties.get(group.id)?.read) || usesDerived(parseTagQuery(expression, app.properties));
      const entries = dynamic ? currentIndex() : notes;
      const old = reuse && !dynamic ? prev?.get(key) : undefined;
      next.set(
        key,
        old ??
          (group
            ? groupedView(entries, expression, group, app.properties)
            : queryView(entries, expression, app.properties)),
      );
    }
    return next;
  });
  const emptyView = queryView([], "", app.properties);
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
    // A folder of the Path property takes notes dropped on it.
    if (!customQuery(expression) && node.key.startsWith("path:") && !look.drop)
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
    const inPath = node.key === pathBranchKey(node.path);
    const { tags, properties } = valuesMatching(expression, app.properties, {
      tags: inPath ? [] : node.path,
      properties: look.initial,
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
    parsed,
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
    expectsOperand,
    partial,
    suggestions,
    insertTag,
    setDraftSort,
    setDraftGroup,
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
