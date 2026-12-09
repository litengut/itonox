import { activityTabId } from "./notes";
import type { DragEvent, ReactNode } from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuSeparator,
} from "@ui-sdk/react/menu";
import {
  Sparkles,
  BookOpen,
  Check,
  Bookmark,
  ChevronRight,
  FileText,
  Folder,
  GitBranch,
  LayoutGrid,
  Plus,
  PenLine,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from "lucide-react";
import { appBranch } from "./branch";
import { Button, buttonVariants } from "./components/ui/button";
import { Kbd } from "./components/ui/kbd";
import { Input } from "./components/ui/input";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { rankSearchItems, searchTerms } from "./fuzzySearch";
import type { LucideIcon } from "lucide-react";
import type { OneNoteSectionTarget } from "../onenote/types";
import { oneNoteLevels } from "../onenote/tags";
import type { Note } from "./notes";
import {
  normalizeTag,
  noteTags,
  parseTagQuery,
  tagQueryTerm,
} from "./tagQuery";
import {
  buildTagTree,
  ownedTags,
  walkTagTree,
  type TagTree,
  type TagTreeNode,
} from "./tagTree";
import {
  iconPalette,
  tagColorClass,
  tagForeground,
  tagIcons,
  type Category,
} from "./sidebarModel";
import { TagColorPicker, TagMenuItems, type TagAppearance } from "./TagMenu";
import { useLastOpened, useToday } from "./timeTags";

const savedQueriesKey = "itonox-sidebar-queries";

type SavedQuery = { expression: string; name: string; tree?: boolean };
type IndexedNote = {
  item: Note;
  /** Tags that may form tree branches, in the note's order (structuralTags). */
  structure: readonly string[];
  tags: ReadonlySet<string>;
};

/**
 * Tags the AI indexer suggested are topics, not structure: a tag the AI put
 * on most of the notes that carry it doesn't form tree branches. A tag that is
 * mostly applied by hand or by sync still counts on every note, even where
 * the AI suggested it too.
 */
function structuralTags(notes: readonly Note[]) {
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

/** Run a tag query and arrange its results as a tree of its own tags. */
function queryTree(indexed: readonly IndexedNote[], expression: string) {
  const { match, terms } = parseTagQuery(expression);
  if (!match) return { results: [] as IndexedNote[], tree: emptyTree };
  const matched = indexed.map(({ tags }) => match(tags));
  const facets = ownedTags(indexed, (index) => matched[index]!, terms);
  for (const tag of facets) if (tag.startsWith("date:")) facets.delete(tag);
  const results = indexed.filter((_, index) => matched[index]);
  const tree = buildTagTree(
    results.map(({ item, structure }) => ({ item, tags: structure })),
    facets,
  );
  return { results, tree };
}
const emptyTree: TagTree<Note> = { children: [], items: [] };

function loadSavedQueries(): SavedQuery[] {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(savedQueriesKey) ?? "[]",
    );
    if (!Array.isArray(saved)) return [];
    const queries = new Map<string, SavedQuery>();
    for (const entry of saved) {
      const expression =
        typeof entry === "string" ? entry.trim() : entry?.expression;
      if (
        typeof expression !== "string" ||
        !expression.trim() ||
        !parseTagQuery(expression).match
      )
        continue;
      const name = typeof entry?.name === "string" ? entry.name.trim() : "";
      queries.set(expression, {
        expression,
        name: name || expression,
        ...(entry?.tree === true && { tree: true }),
      });
    }
    return [...queries.values()];
  } catch {
    return [];
  }
}


type Props = {
  onReveal: () => void;
  onRenameQuery: (name: string, rename: (name: string) => void) => void;
  collapsed: boolean;
  macTitlebar?: boolean;
  onCollapse: () => void;
  tabs: Note[];
  previewTabId: string | null;
  shortcutLabel: (shortcut: string) => string;
  notes: Note[];
  active?: Note;
  activeTabId?: string | null;
  categories: Category[];
  editingTag: string | null;
  onEditTag: (tag: string | null) => void;
  ready: boolean;
  onOpen: (id: string) => void;
  onKeepOpen: (id: string) => void;
  onRenameNote: (id: string, title: string) => void;
  onClose: (id: string) => void;
  onMoveTab: (id: string, targetId: string, after: boolean) => void;
  onTagNote: (id: string, tag: string) => void;
  onGrid: () => void;
  onCreate: () => void;
  onAddCategory: () => void;
  onRemoveCategory: (tag: string) => void;
  onSetAppearance: (tag: string, appearance: TagAppearance) => void;
  onToggleTag: (tag: string) => void;
  onDeleteTag?: (tag: string) => void;
  /** The tag last copied from any tag menu; its color and icon can be pasted. */
  copiedTag: Category | null;
  onCopyTag: (tag: Category) => void;
  onDeleteNote?: (id: string) => void;
  onCreateInOneNote?: (section: OneNoteSectionTarget) => void;
  onUploadToOneNote?: (noteId: string, section: OneNoteSectionTarget) => void;
  footer?: ReactNode;
};

/** Inline title editor: Enter or blur saves, Escape cancels. */
function TitleInput({
  title,
  onDone,
}: {
  title: string;
  onDone: (title: string | null) => void;
}) {
  const [value, setValue] = useState(title);
  const done = useRef(false);
  // Grow to fit the whole title instead of scrolling it sideways.
  const grow = (element: HTMLTextAreaElement | null) => {
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  };
  const finish = (next: string | null) => {
    if (done.current) return;
    done.current = true;
    const trimmed = next?.trim();
    onDone(trimmed && trimmed !== title ? trimmed : null);
  };
  return (
    <textarea
      ref={grow}
      className="note-tab-title-input"
      aria-label="Note title"
      rows={1}
      value={value}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => {
        setValue(event.target.value.replace(/\n/g, ""));
        grow(event.target);
      }}
      onBlur={() => finish(value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          finish(value);
        }
        if (event.key === "Escape") finish(null);
      }}
    />
  );
}

function QueryResult({
  item,
  selected,
  onOpen,
  onKeepOpen,
}: {
  item: Note;
  selected: boolean;
  onOpen: Props["onOpen"];
  onKeepOpen: Props["onKeepOpen"];
}) {
  const Icon = item.kind === "canvas" ? PenLine : FileText;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="note-query-result"
      data-sidebar-note={item.id}
      aria-label={item.title}
      aria-current={selected ? "page" : undefined}
      title={item.title}
      onClick={() => onOpen(item.id)}
      onDoubleClick={() => onKeepOpen(item.id)}
    >
      <Icon size={13} aria-hidden="true" />
      <span className="note-rail-label">{item.title}</span>
    </Button>
  );
}

function QueryOverview({
  name,
  expression,
  saved,
  open,
  onOpenChange,
  results,
  activeId,
  onOpen,
  onKeepOpen,
  children,
}: {
  name: string;
  expression: string;
  saved?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  results: IndexedNote[];
  activeId?: string;
  onOpen: Props["onOpen"];
  onKeepOpen: Props["onKeepOpen"];
  /** Replaces the flat result list, e.g. with a tag tree. */
  children?: ReactNode;
}) {
  const Icon = saved ? Bookmark : Search;
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger
        className={`note-query-trigger ${buttonVariants({
          variant: "ghost",
          size: "sm",
        })}`}
        data-sidebar-query={saved ? expression : undefined}
        aria-label={saved ? undefined : `Query results for ${expression}`}
        title={expression}
      >
        <ChevronRight
          className="note-query-chevron"
          size={14}
          aria-hidden="true"
        />
        <Icon size={14} aria-hidden="true" />
        <span>{name}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="note-query-branch">
        <section aria-label={saved ? `Results for ${name}` : "Query results"}>
          {children ??
            results.map(({ item }) => (
              <QueryResult
                key={item.id}
                item={item}
                selected={item.id === activeId}
                onOpen={onOpen}
                onKeepOpen={onKeepOpen}
              />
            ))}
          {!results.length && (
            <p className="note-sidebar-hint">No matching notes.</p>
          )}
        </section>
      </CollapsibleContent>
    </Collapsible>
  );
}

const treeOpenStorageKey = "itonox-query-tree-open";
/** Open state key of the OneNote heading itself. */
const oneNoteRootKey = "onenote";

function loadTreeOpen(): Set<string> {
  try {
    const raw = window.localStorage.getItem(treeOpenStorageKey);
    if (!raw) return new Set([oneNoteRootKey]);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === "string"))
      : new Set([oneNoteRootKey]);
  } catch {
    return new Set([oneNoteRootKey]);
  }
}

/** How a tag tree branch looks and what can be dropped on it. */
type BranchLook = {
  label: string;
  icon: LucideIcon;
  /** Dropping a note here uploads it to this OneNote section. */
  section?: OneNoteSectionTarget;
};

type TagTreeProps = {
  /** Prefix that keeps open state apart between trees. */
  treeId: string;
  expanded: Set<string>;
  onToggle: (key: string, open: boolean) => void;
  look: (node: TagTreeNode<Note>) => BranchLook;
  activeId?: string;
  onOpen: Props["onOpen"];
  onKeepOpen: Props["onKeepOpen"];
  draggedTab: string | null;
  dropTarget: string | null;
  onDragOverSection: (key: string) => void;
  onDragLeaveSection: (event: DragEvent) => void;
  onDropOnSection: (section: OneNoteSectionTarget) => void;
};

/** A tag tree level: its branches first, then the notes no branch covers. */
function TagTreeLevel({
  tree,
  ...props
}: TagTreeProps & { tree: TagTree<Note> }) {
  return (
    <>
      {tree.children.map((node) => (
        <TagTreeBranch key={node.key} node={node} {...props} />
      ))}
      {tree.items.map((item) => (
        <QueryResult
          key={item.id}
          item={item}
          selected={item.id === props.activeId}
          onOpen={props.onOpen}
          onKeepOpen={props.onKeepOpen}
        />
      ))}
    </>
  );
}

function TagTreeBranch({
  node,
  ...props
}: TagTreeProps & { node: TagTreeNode<Note> }) {
  const { treeId, expanded, onToggle, look, draggedTab, dropTarget } = props;
  const key = `${treeId}:${node.key}`;
  const { label, icon: Icon, section } = look(node);
  const open = expanded.has(key);
  const canDrop = !!section && !!draggedTab;
  return (
    <Collapsible open={open} onOpenChange={(value) => onToggle(key, value)}>
      <CollapsibleTrigger
        className={`note-query-trigger ${buttonVariants({
          variant: "ghost",
          size: "sm",
        })}`}
        title={label}
        data-sidebar-tree-branch={key}
        data-sidebar-tag={node.tag}
        data-drop-target={dropTarget === `tree:${key}` || undefined}
        onDragOver={(event) => {
          if (!canDrop) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          props.onDragOverSection(key);
        }}
        onDragLeave={props.onDragLeaveSection}
        onDrop={(event) => {
          if (!canDrop || !section) return;
          event.preventDefault();
          props.onDropOnSection(section);
        }}
      >
        <ChevronRight
          className="note-query-chevron"
          size={14}
          aria-hidden="true"
        />
        <Icon size={13} aria-hidden="true" />
        <span>{label}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="note-query-branch">
        <section aria-label={label}>
          <TagTreeLevel tree={node} {...props} />
        </section>
      </CollapsibleContent>
    </Collapsible>
  );
}

const oneNoteIcons = {
  notebook: BookOpen,
  group: Folder,
  section: Bookmark,
} satisfies Record<string, LucideIcon>;

/**
 * The OneNote query's special code: name, icon and upload target of a branch
 * come from the synced pages in it. The tree itself is plain tags.
 */
function oneNoteLooks(tree: TagTree<Note>) {
  const looks = new Map<string, BranchLook>();
  walkTagTree(tree.children, (node) => {
    for (const item of node.all) {
      if (!item.oneNote) continue;
      const level = oneNoteLevels(item.oneNote).get(node.tag);
      if (!level) continue;
      const link = item.oneNote;
      looks.set(node.key, {
        label: level.name,
        icon: oneNoteIcons[level.kind],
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

export function NoteSidebar({
  onRenameNote,
  onReveal,
  onRenameQuery,
  collapsed,
  macTitlebar,
  onCollapse,
  tabs,
  previewTabId,
  shortcutLabel,
  notes,
  active,
  activeTabId,
  categories,
  editingTag,
  onEditTag,
  ready,
  onOpen,
  onKeepOpen,
  onClose,
  onMoveTab,
  onTagNote,
  onGrid,
  onCreate,
  onAddCategory,
  onRemoveCategory,
  onSetAppearance,
  onToggleTag,
  onDeleteTag,
  copiedTag,
  onCopyTag,
  onDeleteNote,
  onCreateInOneNote,
  onUploadToOneNote,
  footer,
}: Props) {
  const sidebarBody = useRef<HTMLDivElement>(null);
  const openSection = useRef<HTMLElement>(null);
  const openSectionHeight = useRef<number | null>(null);
  const queryInput = useRef<HTMLInputElement>(null);
  const editing = categories.find(({ tag }) => tag === editingTag);
  const [query, setQuery] = useState("");
  const [draggedTab, setDraggedTab] = useState<string | null>(null);
  const [sidebarMenu] = useState(() => createMenuController());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [savedQueries, setSavedQueries] = useState(loadSavedQueries);
  const [expandedQueries, setExpandedQueries] = useState<Set<string>>(
    () => new Set(),
  );
  const [expandedTree, setExpandedTree] =
    useState<Set<string>>(loadTreeOpen);
  function toggleTreeNode(key: string, open: boolean) {
    setExpandedTree((prev) => {
      const next = new Set(prev);
      if (open) next.add(key);
      else next.delete(key);
      try {
        window.localStorage.setItem(
          treeOpenStorageKey,
          JSON.stringify([...next]),
        );
      } catch {}
      return next;
    });
  }
  const [draftOpen, setDraftOpen] = useState(true);
  const [context, setContext] = useState<{
    expression?: string;
    tag?: string;
    noteId?: string;
    treeBranch?: string;
  }>({});
  const focusOnReveal = useRef(false);

  useLayoutEffect(() => {
    openSectionHeight.current = null;
  }, [collapsed]);

  useLayoutEffect(() => {
    const body = sidebarBody.current;
    const height = openSection.current?.offsetHeight;
    if (!body || !height) return;
    if (openSectionHeight.current !== null) {
      body.scrollTop += height - openSectionHeight.current;
    }
    openSectionHeight.current = height;
  }, [collapsed, tabs.length, previewTabId]);

  useEffect(() => {
    if (!collapsed && focusOnReveal.current) {
      focusOnReveal.current = false;
      queryInput.current?.focus();
    }
  }, [collapsed]);

  useEffect(() => {
    localStorage.setItem(savedQueriesKey, JSON.stringify(savedQueries));
  }, [savedQueries]);

  const { match, error } = useMemo(() => parseTagQuery(query), [query]);
  const lastOpened = useLastOpened();
  const today = useToday();
  const indexedNotes = useMemo(
    () => {
      const sorted = [...notes].sort((a, b) => b.updated - a.updated);
      const structure = structuralTags(sorted);
      return sorted.map((item, index) => {
        const order = [...new Set(noteTags(item).map(normalizeTag))];
        return {
          item,
          structure: structure(index, order),
          tags: new Set(order),
        };
      });
    },
    // Time tags depend on when notes were opened and on today's date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, lastOpened, today],
  );
  const results = useMemo(
    () => (match ? indexedNotes.filter(({ tags }) => match(tags)) : []),
    [indexedNotes, match],
  );

  const draft = query.trim();
  const canSave =
    !!draft &&
    !!match &&
    !savedQueries.some(({ expression }) => expression === draft);
  // OneNote is just the recursive query `onenote`, plus names, icons and
  // upload targets from the synced pages (see oneNoteLooks).
  const oneNote = useMemo(
    () => queryTree(indexedNotes, oneNoteRootKey),
    [indexedNotes],
  );
  const oneNoteLook = useMemo(() => oneNoteLooks(oneNote.tree), [oneNote]);
  const oneNoteSections = useMemo(() => {
    const map = new Map<string, OneNoteSectionTarget>();
    for (const [key, { section }] of oneNoteLook) {
      if (section) map.set(`${oneNoteRootKey}:${key}`, section);
    }
    return map;
  }, [oneNoteLook]);
  const categoryByTag = useMemo(
    () => new Map(categories.map((item) => [normalizeTag(item.tag), item])),
    [categories],
  );
  function tagLook(node: TagTreeNode<Note>): BranchLook {
    const category = categoryByTag.get(node.tag);
    return {
      label: category?.tag ?? node.tag,
      icon: category ? tagIcons[category.icon] : Folder,
    };
  }
  function treeProps(
    treeId: string,
    look: TagTreeProps["look"],
  ): TagTreeProps {
    return {
      treeId,
      look,
      expanded: expandedTree,
      onToggle: toggleTreeNode,
      activeId: active?.id,
      onOpen,
      onKeepOpen,
      draggedTab,
      dropTarget,
      onDragOverSection: (key) => setDropTarget(`tree:${key}`),
      onDragLeaveSection: leaveDropTarget,
      onDropOnSection: (section) => {
        if (draggedTab && onUploadToOneNote) {
          onUploadToOneNote(draggedTab, section);
        }
        endDrag();
      },
    };
  }
  const contextQuery = savedQueries.find(
    ({ expression }) => expression === context.expression,
  );
  const contextNote = notes.find(({ id }) => id === context.noteId);
  const contextTag = categories.find(({ tag }) => tag === context.tag);
  const contextOneNoteSection = context.treeBranch
    ? oneNoteSections.get(context.treeBranch)
    : undefined;

  function expandQuery(expression: string, open: boolean) {
    setExpandedQueries((items) => {
      const next = new Set(items);
      if (open) next.add(expression);
      else next.delete(expression);
      return next;
    });
  }

  function saveQuery() {
    setSavedQueries((items) => [...items, { expression: draft, name: draft }]);
    expandQuery(draft, true);
  }

  function focusQueries() {
    if (collapsed) {
      focusOnReveal.current = true;
      onReveal();
    } else {
      queryInput.current?.focus();
    }
  }

  function identifyContext(target: EventTarget) {
    const row =
      target instanceof Element
        ? target.closest<HTMLElement>(
            "[data-sidebar-query], [data-sidebar-note], [data-sidebar-tag], [data-sidebar-tree-branch]",
          )
        : null;
    setContext({
      expression: row?.dataset.sidebarQuery,
      noteId: row?.dataset.sidebarNote,
      tag: row?.dataset.sidebarTag,
      treeBranch: row?.dataset.sidebarTreeBranch,
    });
  }
  const expectsOperand = !draft || /[&|!(]$/.test(draft);
  const lastTerm = query.match(/[^\s&|!()"#]+$/)?.[0] ?? "";
  const partial =
    lastTerm &&
    !categories.some(({ tag }) => tag.toLowerCase() === lastTerm.toLowerCase())
      ? lastTerm
      : "";
  const suggestions = rankSearchItems(
    categories,
    searchTerms(partial),
    ({ tag }) => tag,
  );

  function updateQuery(value: string) {
    setQuery(value);
    setDraftOpen(true);
    if (savedQueries.some(({ expression }) => expression === value.trim())) {
      expandQuery(value.trim(), true);
    }
    queryInput.current?.focus();
  }

  function insertTag(tag: string) {
    const term = tagQueryTerm(tag);
    if (partial) {
      const prefix = query.slice(0, -partial.length).replace(/#$/, "");
      updateQuery(prefix + term);
    } else if (expectsOperand) {
      updateQuery(query + term);
    } else if (match) {
      updateQuery(`(${draft}) & ${term}`);
    }
  }

  function combineSaved(saved: string, operator: "&" | "|") {
    updateQuery(draft ? `(${draft}) ${operator} (${saved})` : saved);
  }

  function endDrag() {
    setDraggedTab(null);
    setDropTarget(null);
  }

  function leaveDropTarget(event: DragEvent) {
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    )
      return;
    setDropTarget(null);
  }

  function afterMidpoint(event: DragEvent) {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    return event.clientY >= top + height / 2;
  }

  function renderTag({ tag, color, icon, automatic }: Category) {
    const Icon = tagIcons[icon];
    return (
      <Button
        key={tag}
        className="note-query-tag"
        data-sidebar-tag={tag}
        variant="ghost"
        size="sm"
        aria-label={`Use tag ${tag}`}
        title={tag}
        data-drop-target={dropTarget === `tag:${tag}` || undefined}
        onDragOver={(event) => {
          if (automatic || !draggedTab || !ready) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDropTarget(`tag:${tag}`);
        }}
        onDragLeave={leaveDropTarget}
        onDrop={(event) => {
          if (automatic || !draggedTab || !ready) return;
          event.preventDefault();
          onTagNote(draggedTab, tag);
          endDrag();
        }}
        onClick={() => insertTag(tag)}
      >
        <span
          className={`note-tag-icon ${tagColorClass(color)} ${tagForeground(color)}`}
        >
          <Icon size={12} aria-hidden="true" />
        </span>
        <span>{tag}</span>
      </Button>
    );
  }

  const sidebarToggle = (
    <Button
      variant="ghost"
      size="icon-sm"
      className="note-sidebar-toggle"
      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!collapsed}
      aria-controls="note-sidebar"
      title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      onClick={collapsed ? onReveal : onCollapse}
    >
      {collapsed ? (
        <PanelLeftOpen size={16} aria-hidden="true" />
      ) : (
        <PanelLeftClose size={16} aria-hidden="true" />
      )}
    </Button>
  );

  return (
    <Menu controller={sidebarMenu}>
      <MenuContextTrigger
        render={<aside />}
        id="note-sidebar"
        className="note-sidebar"
        aria-label="Note sidebar"
        tabIndex={0}
        onContextMenuCapture={(event) => identifyContext(event.target)}
        onPointerDownCapture={(event) => {
          if (event.pointerType === "touch") identifyContext(event.target);
        }}
        onKeyDownCapture={(event) => {
          if (
            event.key === "ContextMenu" ||
            (event.shiftKey && event.key === "F10")
          ) {
            identifyContext(event.target);
          }
        }}
      >
        {macTitlebar && (
          <div className="note-sidebar-titlebar">
            <div
              className="app-brand"
              aria-label={appBranch ? `Itonox, branch ${appBranch}` : "Itonox"}
            >
              <span className="app-brand-text">
                <span className="app-brand-name">Itonox</span>
                {appBranch && (
                  <span className="app-brand-branch">
                    <GitBranch aria-hidden="true" />
                    <span>{appBranch}</span>
                  </span>
                )}
              </span>
            </div>
            {!collapsed && sidebarToggle}
          </div>
        )}
        {(!macTitlebar || collapsed) && (
          <div className="note-sidebar-toggle-row">{sidebarToggle}</div>
        )}
        <div className="note-sidebar-home">
          <Button
            variant="ghost"
            className="note-sidebar-grid"
            aria-label="All notes"
            aria-current={active || activeTabId ? undefined : "page"}
            aria-keyshortcuts="Meta+O Control+O"
            title="All notes (⌘O / Ctrl+O)"
            onClick={onGrid}
          >
            <span className="note-sidebar-grid-icon">
              <LayoutGrid aria-hidden="true" />
            </span>
            <span className="note-rail-label">All notes</span>
          </Button>
        </div>
        <div className="note-sidebar-body scroll-on-move" ref={sidebarBody}>
          <section
            className="note-open-section"
            ref={openSection}
            aria-label="Open notes"
          >
            <div className="note-sidebar-heading">
              <h2>Open notes</h2>
            </div>
            <nav className="note-tabs" aria-label="Open notes">
              {tabs.map((item, index) => {
                const selected = item.id === (activeTabId ?? active?.id);
                const preview = item.id === previewTabId;
                const Icon =
                  item.id === activityTabId
                    ? Sparkles
                    : item.kind === "canvas"
                    ? PenLine
                    : FileText;
                const shortcut =
                  index < 8 ? index + 1 : index === tabs.length - 1 ? 9 : null;
                return (
                  <div
                    key={item.id}
                    className="note-tab"
                    data-sidebar-note={item.id}
                    data-active={selected}
                    data-preview={preview || undefined}
                    data-dragging={draggedTab === item.id || undefined}
                    data-insert={
                      dropTarget === `before:${item.id}`
                        ? "before"
                        : dropTarget === `after:${item.id}`
                        ? "after"
                        : undefined
                    }
                    draggable={renamingId !== item.id}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(
                        "application/x-itonox-tab",
                        item.id,
                      );
                      event.dataTransfer.effectAllowed = "copyMove";
                      setDraggedTab(item.id);
                    }}
                    onDragEnd={endDrag}
                    onDragOver={(event) => {
                      if (
                        !draggedTab ||
                        draggedTab === item.id ||
                        preview ||
                        draggedTab === previewTabId
                      )
                        return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setDropTarget(
                        `${afterMidpoint(event) ? "after" : "before"}:${
                          item.id
                        }`,
                      );
                    }}
                    onDragLeave={leaveDropTarget}
                    onDrop={(event) => {
                      if (!draggedTab || preview || draggedTab === previewTabId)
                        return;
                      event.preventDefault();
                      onMoveTab(draggedTab, item.id, afterMidpoint(event));
                      endDrag();
                    }}
                  >
                    {renamingId === item.id ? (
                      <TitleInput
                        title={item.title}
                        onDone={(title) => {
                          setRenamingId(null);
                          if (title !== null) onRenameNote(item.id, title);
                        }}
                      />
                    ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="note-tab-trigger"
                      aria-label={item.title}
                      aria-current={selected ? "page" : undefined}
                      title={
                        shortcut
                          ? `${item.title} (${shortcutLabel(
                              String(shortcut),
                            )})${preview ? " · Preview" : ""}`
                          : `${item.title}${preview ? " · Preview" : ""}`
                      }
                      onClick={() => onOpen(item.id)}
                      onDoubleClick={() => {
                        onKeepOpen(item.id);
                        setRenamingId(item.id);
                      }}
                      aria-keyshortcuts={
                        preview ? undefined : "Alt+ArrowUp Alt+ArrowDown"
                      }
                      onKeyDown={(event) => {
                        if (
                          !event.altKey ||
                          event.metaKey ||
                          event.ctrlKey ||
                          event.shiftKey
                        )
                          return;
                        if (
                          event.key !== "ArrowUp" &&
                          event.key !== "ArrowDown"
                        )
                          return;
                        const after = event.key === "ArrowDown";
                        const neighbor = tabs[index + (after ? 1 : -1)];
                        if (
                          neighbor &&
                          !preview &&
                          neighbor.id !== previewTabId
                        ) {
                          event.preventDefault();
                          onMoveTab(item.id, neighbor.id, after);
                        }
                      }}
                    >
                      <Icon size={13} aria-hidden="true" />
                      <span className="note-rail-label">{item.title}</span>
                      {shortcut && (
                        <Kbd className="ml-auto shrink-0" aria-hidden="true">
                          {shortcutLabel(String(shortcut))}
                        </Kbd>
                      )}
                    </Button>
                    )}
                    {renamingId !== item.id && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="note-tab-close"
                      aria-label={`Close ${item.title}`}
                      title={`Close ${item.title}`}
                      onClick={() => onClose(item.id)}
                    >
                      <X size={12} />
                    </Button>
                    )}
                  </div>
                );
              })}
            </nav>
            <Button
              variant="ghost"
              className="note-tab-new"
              aria-label="New note"
              title={`New Excalidraw canvas (${shortcutLabel("T")})`}
              disabled={!ready}
              onClick={onCreate}
            >
              <Plus aria-hidden="true" />
              <span className="note-rail-label">New note</span>
            </Button>
          </section>
          {collapsed ? (
            <Button
              className="note-sidebar-search-rail"
              variant="ghost"
              size="icon"
              aria-label="Search"
              title="Search"
              onClick={focusQueries}
            >
              <Search size={16} aria-hidden="true" />
            </Button>
          ) : (
            <section className="note-query-section" aria-label="Tag queries">
              <div className="note-query-search">
                <div className="note-query-input-row">
                  <Search size={15} aria-hidden="true" />
                  <Input
                    type="search"
                    id="note-tag-query"
                    ref={queryInput}
                    placeholder="Search"
                    aria-label="Search"
                    aria-describedby={error ? "note-query-error" : undefined}
                    aria-invalid={!!error}
                    autoComplete="off"
                    spellCheck={false}
                    value={query}
                    onValueChange={(value) => {
                      setQuery(value);
                      setDraftOpen(true);
                      if (
                        savedQueries.some(
                          ({ expression }) => expression === value.trim(),
                        )
                      ) {
                        expandQuery(value.trim(), true);
                      }
                    }}
                  />
                </div>
                {canSave && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="note-query-save"
                    aria-label="Save query"
                    onClick={() => {
                      saveQuery();
                      queryInput.current?.focus();
                    }}
                  >
                    Save
                  </Button>
                )}
              </div>
              {error && (
                <p className="note-query-error" id="note-query-error">
                  {error}
                </p>
              )}
              {draft && (partial || expectsOperand) && (
                <div className="note-query-tags" aria-label="Tag suggestions">
                  {suggestions.map(renderTag)}
                </div>
              )}
              {canSave && (
                <QueryOverview
                  name={draft}
                  expression={draft}
                  open={draftOpen}
                  onOpenChange={setDraftOpen}
                  results={results}
                  activeId={active?.id}
                  onOpen={onOpen}
                  onKeepOpen={onKeepOpen}
                />
              )}
              {oneNote.results.length > 0 && (
                <section
                  aria-label="OneNote notebooks"
                  data-sidebar-onenote-tree
                >
                  <Collapsible
                    open={expandedTree.has(oneNoteRootKey)}
                    onOpenChange={(value) =>
                      toggleTreeNode(oneNoteRootKey, value)
                    }
                  >
                    <CollapsibleTrigger
                      className="note-sidebar-heading note-sidebar-heading-trigger"
                      title="Synced OneNote notebooks"
                    >
                      <ChevronRight
                        className="note-query-chevron"
                        size={14}
                        aria-hidden="true"
                      />
                      <h2>OneNote</h2>
                      <span className="ms-auto text-[11px] text-muted-foreground">
                        {oneNote.results.length}
                      </span>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <TagTreeLevel
                        tree={oneNote.tree}
                        {...treeProps(oneNoteRootKey, (node) => ({
                          ...tagLook(node),
                          ...oneNoteLook.get(node.key),
                        }))}
                      />
                    </CollapsibleContent>
                  </Collapsible>
                </section>
              )}
              {savedQueries.length > 0 && (
                <section aria-label="Saved queries">
                  <div className="note-sidebar-heading">
                    <h2>Saved queries</h2>
                  </div>
                  {savedQueries.map(({ name, expression, tree }) => {
                    const open = expandedQueries.has(expression);
                    const shown = open
                      ? queryTree(indexedNotes, expression)
                      : { results: [], tree: emptyTree };
                    return (
                      <QueryOverview
                        key={expression}
                        name={name}
                        expression={expression}
                        saved
                        open={open}
                        onOpenChange={(value) => expandQuery(expression, value)}
                        results={shown.results}
                        activeId={active?.id}
                        onOpen={onOpen}
                        onKeepOpen={onKeepOpen}
                      >
                        {tree && (
                          <TagTreeLevel
                            tree={shown.tree}
                            {...treeProps(`query:${expression}`, tagLook)}
                          />
                        )}
                      </QueryOverview>
                    );
                  })}
                </section>
              )}
            </section>
          )}
        </div>
        {footer}
        <Dialog
          open={!!editing}
          onOpenChange={(open) => {
            if (!open) onEditTag(null);
          }}
        >
          {editing && (
            <DialogContent className="note-tag-dialog sm:max-w-xl">
              <DialogHeader>
                <DialogTitle>Customize tag</DialogTitle>
                <DialogDescription>
                  Choose a color and icon for {editing.tag}.
                </DialogDescription>
              </DialogHeader>
              <TagColorPicker
                value={editing.color}
                onPick={(color) => onSetAppearance(editing.tag, { color })}
              />
              <div
                className="note-tag-palette"
                role="group"
                aria-label="Tag icons"
              >
                {iconPalette.map((icon) => {
                  const Icon = tagIcons[icon];
                  const selected = icon === editing.icon;
                  return (
                    <Button
                      key={icon}
                      variant={selected ? "secondary" : "outline"}
                      size="sm"
                      aria-pressed={selected}
                      onClick={() => onSetAppearance(editing.tag, { icon })}
                    >
                      <Icon aria-hidden="true" />
                      {icon}
                      {selected && <Check size={12} aria-hidden="true" />}
                    </Button>
                  );
                })}
              </div>
              <DialogFooter>
                {!editing.automatic && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      onRemoveCategory(editing.tag);
                      onEditTag(null);
                    }}
                  >
                    {notes.some((item) =>
                      item.tags?.some(
                        (tag) =>
                          tag.toLowerCase() === editing.tag.toLowerCase(),
                      ),
                    )
                      ? "Reset tag appearance"
                      : "Remove tag"}
                  </Button>
                )}
                <Button onClick={() => onEditTag(null)}>Done</Button>
              </DialogFooter>
            </DialogContent>
          )}
        </Dialog>
      </MenuContextTrigger>
      <MenuContent className="note-tag-menu">
        {contextQuery && (
          <>
            <MenuItem
              value="rename-query"
              className="note-tag-menu-item"
              onSelect={() => {
                onRenameQuery(contextQuery.name, (name) =>
                  setSavedQueries((items) =>
                    items.map((item) =>
                      item.expression === contextQuery.expression
                        ? { ...item, name }
                        : item,
                    ),
                  ),
                );
              }}
            >
              Rename query…
            </MenuItem>
            <MenuItem
              value="edit-query"
              className="note-tag-menu-item"
              onSelect={() => updateQuery(contextQuery.expression)}
            >
              Load into search
            </MenuItem>
            <MenuItem
              value="toggle-query-tree"
              className="note-tag-menu-item"
              onSelect={() =>
                setSavedQueries((items) =>
                  items.map((item) =>
                    item.expression === contextQuery.expression
                      ? { ...item, tree: !item.tree }
                      : item,
                  ),
                )
              }
            >
              {contextQuery.tree ? "Show as list" : "Show as tree"}
            </MenuItem>
            <MenuItem
              value="combine-and"
              className="note-tag-menu-item"
              disabled={!draft || !match}
              onSelect={() => combineSaved(contextQuery.expression, "&")}
            >
              Combine with AND
            </MenuItem>
            <MenuItem
              value="combine-or"
              className="note-tag-menu-item"
              disabled={!draft || !match}
              onSelect={() => combineSaved(contextQuery.expression, "|")}
            >
              Combine with OR
            </MenuItem>
            <MenuItem
              value="remove-query"
              className="note-tag-menu-item"
              onSelect={() => {
                setSavedQueries((items) =>
                  items.filter(
                    ({ expression }) => expression !== contextQuery.expression,
                  ),
                );
                expandQuery(contextQuery.expression, false);
              }}
            >
              Remove saved query
            </MenuItem>
          </>
        )}
        {contextNote && (
          <>
            <MenuItem
              value="open-note"
              className="note-tag-menu-item"
              onSelect={() => onOpen(contextNote.id)}
            >
              Open note
            </MenuItem>
            <MenuItem
              value="keep-note"
              className="note-tag-menu-item"
              onSelect={() => onKeepOpen(contextNote.id)}
            >
              Keep note open
            </MenuItem>
            {tabs.some(({ id }) => id === contextNote.id) && (
              <MenuItem
                value="close-note"
                className="note-tag-menu-item"
                onSelect={() => onClose(contextNote.id)}
              >
                Close note tab
              </MenuItem>
            )}
            {copiedTag && !copiedTag.automatic && (
              <MenuItem
                value="paste-tag-on-note"
                className="note-tag-menu-item"
                disabled={
                  !ready ||
                  !!contextNote.tags?.some(
                    (tag) => tag.toLowerCase() === copiedTag.tag.toLowerCase(),
                  )
                }
                onSelect={() => onTagNote(contextNote.id, copiedTag.tag)}
              >
                Paste tag “{copiedTag.tag}”
              </MenuItem>
            )}
            {onDeleteNote && (
              <MenuItem
                value="delete-note"
                className="note-tag-menu-item text-destructive"
                onSelect={() => onDeleteNote(contextNote.id)}
              >
                Delete note
              </MenuItem>
            )}
          </>
        )}
        {contextOneNoteSection && onCreateInOneNote && (
          <MenuItem
            value="new-onenote-note"
            className="note-tag-menu-item"
            onSelect={() => onCreateInOneNote(contextOneNoteSection)}
          >
            New note in {contextOneNoteSection.sectionName}
          </MenuItem>
        )}
        {contextTag && (
          <>
            <MenuItem
              value="use-tag"
              className="note-tag-menu-item"
              disabled={!partial && !expectsOperand && !match}
              onSelect={() => insertTag(contextTag.tag)}
            >
              Use tag in query
            </MenuItem>
            {!contextTag.automatic && active && (
              <MenuItem
                value="toggle-tag"
                className="note-tag-menu-item"
                disabled={!ready}
                onSelect={() => onToggleTag(contextTag.tag)}
              >
                {active.tags?.some(
                  (tag) => tag.toLowerCase() === contextTag.tag.toLowerCase(),
                )
                  ? "Remove tag from open note"
                  : "Add tag to open note"}
              </MenuItem>
            )}
            <MenuSeparator className="note-context-separator" />
            <TagMenuItems
              tag={contextTag}
              copiedTag={copiedTag}
              onCopyTag={onCopyTag}
              onSetAppearance={onSetAppearance}
              onEditTag={onEditTag}
              onDeleteTag={onDeleteTag}
              onDone={() => sidebarMenu.close()}
            />
          </>
        )}
        {(contextQuery ||
          contextNote ||
          contextTag ||
          contextOneNoteSection) && (
          <MenuSeparator className="note-context-separator" />
        )}
        <MenuItem
          value="new-note"
          className="note-tag-menu-item"
          disabled={!ready}
          onSelect={onCreate}
        >
          New note
        </MenuItem>
        <MenuItem
          value="all-notes"
          className="note-tag-menu-item"
          onSelect={onGrid}
        >
          All notes
        </MenuItem>
        <MenuItem
          value="search-tags"
          className="note-tag-menu-item"
          onSelect={focusQueries}
        >
          Search
        </MenuItem>
        <MenuItem
          value="toggle-sidebar"
          className="note-tag-menu-item"
          onSelect={collapsed ? onReveal : onCollapse}
        >
          {collapsed ? "Expand sidebar" : "Collapse sidebar"}
        </MenuItem>
        {canSave && (
          <MenuItem
            value="save-query"
            className="note-tag-menu-item"
            onSelect={saveQuery}
          >
            Save current query
          </MenuItem>
        )}
        <MenuItem
          value="add-tag"
          className="note-tag-menu-item"
          onSelect={onAddCategory}
        >
          Add tag…
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
