import type { DragEvent, ReactNode } from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuSeparator,
} from "@ui-sdk/react/menu";
import {
  BookOpen,
  Briefcase,
  CalendarDays,
  Check,
  Bookmark,
  ChevronRight,
  CodeXml,
  Flag,
  FileText,
  Folder,
  GitBranch,
  Heart,
  LayoutGrid,
  Lightbulb,
  NotebookPen,
  Plus,
  PenLine,
  Search,
  Star,
  Tag,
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
import type { OneNoteSectionTarget } from "../onenote/types";
import type { Note } from "./notes";
import {
  creationDateTag,
  normalizeTag,
  noteTags,
  parseTagQuery,
  tagQueryTerm,
} from "./tagQuery";

export const tagColors = {
  Sky: "bg-sky-500",
  Emerald: "bg-emerald-500",
  Violet: "bg-violet-500",
  Amber: "bg-amber-500",
  Rose: "bg-rose-500",
  Teal: "bg-teal-500",
  Orange: "bg-orange-500",
  Blue: "bg-blue-500",
  Fuchsia: "bg-fuchsia-500",
  Lime: "bg-lime-500",
  Red: "bg-red-500",
  Slate: "bg-slate-500",
};

export type TagColor = keyof typeof tagColors;
export const tagIcons = {
  Tag,
  Folder,
  Book: BookOpen,
  Work: Briefcase,
  Calendar: CalendarDays,
  Code: CodeXml,
  Flag,
  Heart,
  Idea: Lightbulb,
  Search,
  Star,
};
type TagIcon = keyof typeof tagIcons;
const iconPalette = Object.keys(tagIcons) as TagIcon[];
export function loadTagIcon(value: unknown): TagIcon {
  return iconPalette.find((icon) => icon === value) ?? "Tag";
}

export type Category = {
  tag: string;
  color: TagColor;
  icon: TagIcon;
  automatic?: boolean;
};
type TagAppearance = Partial<Pick<Category, "color" | "icon">>;
export const tagPalette = Object.keys(tagColors) as TagColor[];
const savedQueriesKey = "itonox-sidebar-queries";

type SavedQuery = { expression: string; name: string };
type IndexedNote = { item: Note; tags: ReadonlySet<string> };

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
      queries.set(expression, { expression, name: name || expression });
    }
    return [...queries.values()];
  } catch {
    return [];
  }
}

export function sidebarTags(notes: Note[], saved: Category[]): Category[] {
  const tags = new Map<string, Category>();
  const dates = new Set(notes.map(creationDateTag));
  const appearance = new Map(
    saved.map((item) => [normalizeTag(item.tag), item]),
  );
  for (const [key, item] of appearance) {
    if (key !== "/dates" && key === item.tag.toLowerCase() && !dates.has(key)) {
      tags.set(key, item);
    }
  }
  for (const note of notes) {
    for (const tag of noteTags(note)) {
      const key = normalizeTag(tag);
      if (tags.has(key)) continue;
      const automatic = dates.has(key);
      tags.set(key, {
        color: "Slate",
        icon: automatic ? "Calendar" : "Tag",
        ...appearance.get(key),
        tag: automatic ? key : tag,
        automatic,
      });
    }
  }
  return [...tags.values()].sort((a, b) => {
    if (!!a.automatic !== !!b.automatic)
      return Number(!!a.automatic) - Number(!!b.automatic);
    return a.automatic
      ? b.tag.localeCompare(a.tag)
      : a.tag.localeCompare(b.tag);
  });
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
  categories: Category[];
  editingTag: string | null;
  onEditTag: (tag: string | null) => void;
  ready: boolean;
  onOpen: (id: string) => void;
  onKeepOpen: (id: string) => void;
  onClose: (id: string) => void;
  onMoveTab: (id: string, targetId: string, after: boolean) => void;
  onTagNote: (id: string, tag: string) => void;
  onGrid: () => void;
  onCreate: () => void;
  onAddCategory: () => void;
  onRemoveCategory: (tag: string) => void;
  onSetAppearance: (tag: string, appearance: TagAppearance) => void;
  onToggleTag: (tag: string) => void;
  onDeleteNote?: (id: string) => void;
  onCreateInOneNote?: (section: OneNoteSectionTarget) => void;
  onUploadToOneNote?: (noteId: string, section: OneNoteSectionTarget) => void;
  footer?: ReactNode;
};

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
        <Icon size={14} aria-hidden="true" />
        <span>{name}</span>
        <ChevronRight
          className="note-query-chevron"
          size={14}
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="note-query-branch">
        <section aria-label={saved ? `Results for ${name}` : "Query results"}>
          {results.map(({ item }) => (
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

export type OneNoteTreeNode = {
  key: string;
  name: string;
  kind: "notebook" | "group" | "section";
  children: OneNoteTreeNode[];
  notes: Note[];
  section?: OneNoteSectionTarget;
};

const oneNoteTreeStorageKey = "itonox-onenote-tree-open";

function loadOneNoteTreeOpen(): Set<string> {
  try {
    const raw = window.localStorage.getItem(oneNoteTreeStorageKey);
    if (!raw) return new Set(["__onenote_root__"]);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === "string"))
      : new Set(["__onenote_root__"]);
  } catch {
    return new Set(["__onenote_root__"]);
  }
}

export function buildOneNoteTree(notes: readonly Note[]): OneNoteTreeNode[] {
  const roots = new Map<string, OneNoteTreeNode>();
  const slugKey = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[\s/]+/g, "-")
      .replace(/-+/g, "-");

  function getOrCreate(
    map: Map<string, OneNoteTreeNode>,
    parentChildren: OneNoteTreeNode[],
    key: string,
    name: string,
    kind: OneNoteTreeNode["kind"],
    preferName: boolean,
  ): OneNoteTreeNode {
    let node = map.get(key);
    if (!node) {
      node = { key, name, kind, children: [], notes: [] };
      map.set(key, node);
      parentChildren.push(node);
    } else if (preferName) {
      node.name = name;
    }
    return node;
  }

  const rootList: OneNoteTreeNode[] = [];
  const childMaps = new WeakMap<OneNoteTreeNode, Map<string, OneNoteTreeNode>>();
  const mapFor = (node: OneNoteTreeNode) => {
    let m = childMaps.get(node);
    if (!m) {
      m = new Map();
      childMaps.set(node, m);
    }
    return m;
  };

  for (const item of notes) {
    let notebookName: string | undefined;
    let groupPath: string[] = [];
    let sectionName: string | undefined;
    const fromMeta = !!item.oneNote;

    if (item.oneNote) {
      notebookName = item.oneNote.notebookName || "OneNote";
      groupPath = item.oneNote.groupPath ?? [];
      sectionName = item.oneNote.sectionName || "Section";
    } else {
      const tag = item.tags?.find((t) => t.toLowerCase().startsWith("onenote/"));
      if (!tag) continue;
      const parts = tag.split("/").slice(1).filter(Boolean);
      if (!parts.length) continue;
      notebookName = parts[0]!;
      sectionName = parts.length > 1 ? parts[parts.length - 1]! : "General";
      groupPath = parts.slice(1, -1);
    }

    let current = getOrCreate(
      roots,
      rootList,
      `nb:${slugKey(notebookName)}`,
      notebookName,
      "notebook",
      fromMeta,
    );
    for (const group of groupPath) {
      current = getOrCreate(
        mapFor(current),
        current.children,
        `${current.key}/g:${slugKey(group)}`,
        group,
        "group",
        fromMeta,
      );
    }
    const section = getOrCreate(
      mapFor(current),
      current.children,
      `${current.key}/s:${slugKey(sectionName)}`,
      sectionName,
      "section",
      fromMeta,
    );
    if (item.oneNote && !section.section) {
      section.section = {
        siteUrl: item.oneNote.siteUrl,
        notebookId: item.oneNote.notebookId,
        notebookName: item.oneNote.notebookName,
        sectionPath: item.oneNote.sectionPath,
        sectionName: item.oneNote.sectionName,
        groupPath: item.oneNote.groupPath,
      };
    }
    section.notes.push(item);
  }

  const sortNodes = (list: OneNoteTreeNode[]) => {
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    for (const node of list) {
      sortNodes(node.children);
    }
  };
  sortNodes(rootList);
  return rootList;
}

function OneNoteTreeBranch({
  node,
  expanded,
  onToggle,
  activeId,
  onOpen,
  onKeepOpen,
  draggedTab,
  dropTarget,
  onDragOverSection,
  onDragLeaveSection,
  onDropOnSection,
}: {
  node: OneNoteTreeNode;
  expanded: Set<string>;
  onToggle: (key: string, open: boolean) => void;
  activeId?: string;
  onOpen: Props["onOpen"];
  onKeepOpen: Props["onKeepOpen"];
  draggedTab: string | null;
  dropTarget: string | null;
  onDragOverSection: (key: string) => void;
  onDragLeaveSection: (event: DragEvent) => void;
  onDropOnSection: (section: OneNoteSectionTarget) => void;
}) {
  const Icon =
    node.kind === "notebook"
      ? BookOpen
      : node.kind === "group"
        ? Folder
        : Bookmark;
  const open = expanded.has(node.key);
  const canDrop = node.kind === "section" && !!node.section && !!draggedTab;
  return (
    <Collapsible
      open={open}
      onOpenChange={(value) => onToggle(node.key, value)}
    >
      <CollapsibleTrigger
        className={`note-query-trigger ${buttonVariants({
          variant: "ghost",
          size: "sm",
        })}`}
        title={node.name}
        data-sidebar-onenote-section={node.section ? node.key : undefined}
        data-drop-target={dropTarget === `onenote:${node.key}` || undefined}
        onDragOver={(event) => {
          if (!canDrop) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          onDragOverSection(node.key);
        }}
        onDragLeave={onDragLeaveSection}
        onDrop={(event) => {
          if (!canDrop || !node.section) return;
          event.preventDefault();
          onDropOnSection(node.section);
        }}
      >
        <Icon size={13} aria-hidden="true" />
        <span>{node.name}</span>
        <ChevronRight
          className="note-query-chevron"
          size={13}
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="note-query-branch">
        <section aria-label={node.name}>
          {node.children.map((child) => (
            <OneNoteTreeBranch
              key={child.key}
              node={child}
              expanded={expanded}
              onToggle={onToggle}
              activeId={activeId}
              onOpen={onOpen}
              onKeepOpen={onKeepOpen}
              draggedTab={draggedTab}
              dropTarget={dropTarget}
              onDragOverSection={onDragOverSection}
              onDragLeaveSection={onDragLeaveSection}
              onDropOnSection={onDropOnSection}
            />
          ))}
          {node.notes.map((item) => (
            <QueryResult
              key={item.id}
              item={item}
              selected={item.id === activeId}
              onOpen={onOpen}
              onKeepOpen={onKeepOpen}
            />
          ))}
        </section>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function NoteSidebar({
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
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [savedQueries, setSavedQueries] = useState(loadSavedQueries);
  const [expandedQueries, setExpandedQueries] = useState<Set<string>>(
    () => new Set(),
  );
  const [expandedOneNote, setExpandedOneNote] = useState<Set<string>>(
    loadOneNoteTreeOpen,
  );
  const oneNoteTree = useMemo(() => buildOneNoteTree(notes), [notes]);
  const oneNoteCount = useMemo(
    () =>
      notes.filter(
        (n) =>
          !!n.oneNote ||
          !!n.tags?.some((t) => t.toLowerCase().startsWith("onenote/")),
      ).length,
    [notes],
  );
  function toggleOneNoteNode(key: string, open: boolean) {
    setExpandedOneNote((prev) => {
      const next = new Set(prev);
      if (open) next.add(key);
      else next.delete(key);
      try {
        window.localStorage.setItem(
          oneNoteTreeStorageKey,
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
    oneNoteSectionKey?: string;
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
  const indexedNotes = useMemo(
    () =>
      [...notes]
        .sort((a, b) => b.updated - a.updated)
        .map((item) => ({
          item,
          tags: new Set(noteTags(item).map(normalizeTag)),
        })),
    [notes],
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
  const oneNoteSectionsByKey = useMemo(() => {
    const map = new Map<string, OneNoteSectionTarget>();
    const walk = (nodes: OneNoteTreeNode[]) => {
      for (const n of nodes) {
        if (n.section) map.set(n.key, n.section);
        walk(n.children);
      }
    };
    walk(oneNoteTree);
    return map;
  }, [oneNoteTree]);
  const contextQuery = savedQueries.find(
    ({ expression }) => expression === context.expression,
  );
  const contextNote = notes.find(({ id }) => id === context.noteId);
  const contextTag = categories.find(({ tag }) => tag === context.tag);
  const contextOneNoteSection = context.oneNoteSectionKey
    ? oneNoteSectionsByKey.get(context.oneNoteSectionKey)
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
            "[data-sidebar-query], [data-sidebar-note], [data-sidebar-tag], [data-sidebar-onenote-section]",
          )
        : null;
    setContext({
      expression: row?.dataset.sidebarQuery,
      noteId: row?.dataset.sidebarNote,
      tag: row?.dataset.sidebarTag,
      oneNoteSectionKey: row?.dataset.sidebarOnenoteSection,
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
        <span className={`note-tag-icon ${tagColors[color]}`}>
          <Icon size={12} aria-hidden="true" />
        </span>
        <span>{tag}</span>
      </Button>
    );
  }

  return (
    <Menu>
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
              <span className="app-brand-icon">
                <NotebookPen aria-hidden="true" />
              </span>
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
          </div>
        )}
        <div className="note-sidebar-home">
          <Button
            variant="ghost"
            className="note-sidebar-grid"
            aria-label="All notes"
            aria-current={active ? undefined : "page"}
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
                const selected = item.id === active?.id;
                const preview = item.id === previewTabId;
                const Icon = item.kind === "canvas" ? PenLine : FileText;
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
                    draggable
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
                      onDoubleClick={() => onKeepOpen(item.id)}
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
              {oneNoteTree.length > 0 && (
                <section aria-label="OneNote notebooks" data-sidebar-onenote-tree>
                  <div className="note-sidebar-heading">
                    <h2>OneNote</h2>
                    <span className="text-[11px] text-muted-foreground">
                      {oneNoteCount}
                    </span>
                  </div>
                  <Collapsible
                    open={expandedOneNote.has("__onenote_root__")}
                    onOpenChange={(value) =>
                      toggleOneNoteNode("__onenote_root__", value)
                    }
                  >
                    <CollapsibleTrigger
                      className={`note-query-trigger ${buttonVariants({
                        variant: "ghost",
                        size: "sm",
                      })}`}
                      title="Synced OneNote notebooks"
                    >
                      <BookOpen size={14} aria-hidden="true" />
                      <span>All OneNote pages</span>
                      <ChevronRight
                        className="note-query-chevron"
                        size={14}
                        aria-hidden="true"
                      />
                    </CollapsibleTrigger>
                    <CollapsibleContent className="note-query-branch">
                      <section aria-label="OneNote tree">
                        {oneNoteTree.map((node) => (
                          <OneNoteTreeBranch
                            key={node.key}
                            node={node}
                            expanded={expandedOneNote}
                            onToggle={toggleOneNoteNode}
                            activeId={active?.id}
                            onOpen={onOpen}
                            onKeepOpen={onKeepOpen}
                            draggedTab={draggedTab}
                            dropTarget={dropTarget}
                            onDragOverSection={(key) =>
                              setDropTarget(`onenote:${key}`)
                            }
                            onDragLeaveSection={leaveDropTarget}
                            onDropOnSection={(section) => {
                              if (draggedTab && onUploadToOneNote) {
                                onUploadToOneNote(draggedTab, section);
                              }
                              endDrag();
                            }}
                          />
                        ))}
                      </section>
                    </CollapsibleContent>
                  </Collapsible>
                </section>
              )}
              {savedQueries.length > 0 && (
                <section aria-label="Saved queries">
                  <div className="note-sidebar-heading">
                    <h2>Saved queries</h2>
                  </div>
                  {savedQueries.map(({ name, expression }) => {
                    const open = expandedQueries.has(expression);
                    const matcher = open
                      ? parseTagQuery(expression).match
                      : null;
                    return (
                      <QueryOverview
                        key={expression}
                        name={name}
                        expression={expression}
                        saved
                        open={open}
                        onOpenChange={(value) => expandQuery(expression, value)}
                        results={
                          matcher
                            ? indexedNotes.filter(({ tags }) => matcher(tags))
                            : []
                        }
                        activeId={active?.id}
                        onOpen={onOpen}
                        onKeepOpen={onKeepOpen}
                      />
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
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Customize tag</DialogTitle>
                <DialogDescription>
                  Choose a color and icon for {editing.tag}.
                </DialogDescription>
              </DialogHeader>
              <div
                className="note-tag-palette"
                role="group"
                aria-label="Tag colors"
              >
                {tagPalette.map((color) => (
                  <Button
                    key={color}
                    variant={color === editing.color ? "secondary" : "outline"}
                    size="sm"
                    aria-pressed={color === editing.color}
                    onClick={() => onSetAppearance(editing.tag, { color })}
                  >
                    <span className={`note-tag-dot ${tagColors[color]}`} />
                    {color}
                    {color === editing.color && (
                      <Check size={12} aria-hidden="true" />
                    )}
                  </Button>
                ))}
              </div>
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
            <MenuItem
              value="customize-tag"
              className="note-tag-menu-item"
              onSelect={() => onEditTag(contextTag.tag)}
            >
              Customize tag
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
