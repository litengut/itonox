import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import { ContextMenu } from "@base-ui/react/context-menu";
import {
  BookOpen,
  Briefcase,
  CalendarDays,
  Check,
  ChevronRight,
  CodeXml,
  Flag,
  FileText,
  Folder,
  Heart,
  LayoutGrid,
  Lightbulb,
  Minus,
  PenLine,
  Plus,
  Star,
  Tag,
  X,
} from "lucide-react";
import { Button } from "./components/ui/button";
import { Kbd } from "./components/ui/kbd";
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
import { noteCreationDate, type Note } from "./notes";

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
const tagIcons = {
  Tag,
  Folder,
  Book: BookOpen,
  Work: Briefcase,
  Calendar: CalendarDays,
  Code: CodeXml,
  Flag,
  Heart,
  Idea: Lightbulb,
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
const dateRoot = "/Dates";

export function sidebarTags(notes: Note[], saved: Category[]): Category[] {
  const savedByTag = new Map(saved.map((item) => [item.tag, item]));
  const dates = [...new Set(notes.map(noteCreationDate))].sort().reverse();
  return [
    ...saved.filter(
      ({ tag }) => tag !== dateRoot && !tag.startsWith(`${dateRoot}/`),
    ),
    ...[dateRoot, ...dates.map((date) => `${dateRoot}/${date}`)].map(
      (tag): Category => ({
        tag,
        color: "Slate",
        icon: "Calendar",
        ...savedByTag.get(tag),
        automatic: true,
      }),
    ),
  ];
}

type Props = {
  collapsed: boolean;
  tabs: Note[];
  previewTabId: string | null;
  notes: Note[];
  active?: Note;
  categories: Category[];
  editingTag: string | null;
  onEditTag: (tag: string | null) => void;
  shortcutLabel: (shortcut: string) => string;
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
};

type TagBranch = {
  tag: string;
  label: string;
  category?: Category;
  children: Map<string, TagBranch>;
};

function buildTagTree(categories: Category[]) {
  const tree = new Map<string, TagBranch>();
  for (const category of categories) {
    const segments = (
      category.automatic ? category.tag.slice(1) : category.tag
    ).split("/");
    const labels = segments.every(Boolean) ? segments : [category.tag];
    let children = tree;
    let tag = "";
    for (const label of labels) {
      tag = tag ? `${tag}/${label}` : category.automatic ? `/${label}` : label;
      let branch = children.get(tag);
      if (!branch) {
        branch = { tag, label, children: new Map() };
        children.set(tag, branch);
      }
      if (tag === category.tag) branch.category = category;
      children = branch.children;
    }
  }
  return tree;
}

function CategoryNote({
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
      className="note-category-item"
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

export function NoteSidebar({
  collapsed,
  tabs,
  previewTabId,
  notes,
  active,
  categories,
  editingTag,
  onEditTag,
  shortcutLabel,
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
}: Props) {
  const sidebarBody = useRef<HTMLDivElement>(null);
  const openSection = useRef<HTMLElement>(null);
  const openSectionHeight = useRef<number | null>(null);
  const editing = categories.find(({ tag }) => tag === editingTag);
  const [draggedTab, setDraggedTab] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [expandedTags, setExpandedTags] = useState<Record<string, boolean>>({});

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

  const tagTree = useMemo(() => buildTagTree(categories), [categories]);
  const notesByTag = useMemo(() => {
    const groups = new Map<string, Note[]>();
    for (const item of [...notes].sort((a, b) => b.updated - a.updated)) {
      for (const tag of new Set([
        ...(item.tags ?? []),
        `${dateRoot}/${noteCreationDate(item)}`,
      ])) {
        const group = groups.get(tag);
        if (group) group.push(item);
        else groups.set(tag, [item]);
      }
    }
    return groups;
  }, [notes]);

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

  function renderTag({ tag, label, category, children }: TagBranch) {
    const expanded = Object.hasOwn(expandedTags, tag) && expandedTags[tag];
    if (collapsed && !expanded) return null;

    const Icon = category ? tagIcons[category.icon] : Folder;
    const canAssign = category && !category.automatic;
    const tagged = notesByTag.get(tag) ?? [];
    const isTagged = active?.tags?.includes(tag);
    const tagAction = isTagged
      ? `Remove ${tag} from open note`
      : `Add ${tag} to open note`;
    const trigger = (
      <CollapsibleTrigger
        render={
          <Button variant="ghost" size="sm" className="note-category-trigger" />
        }
        aria-label={label}
        title={tag.startsWith("/") ? tag.slice(1) : tag}
      >
        <ChevronRight size={14} aria-hidden="true" />
        <span
          className={
            category
              ? `note-tag-icon ${tagColors[category.color]}`
              : "note-tag-row-icon"
          }
        >
          <Icon size={16} aria-hidden="true" />
        </span>
        <span className="note-rail-label">{label}</span>
      </CollapsibleTrigger>
    );
    return (
      <Collapsible
        key={tag}
        open={expanded}
        onOpenChange={(open) =>
          setExpandedTags((items) => ({ ...items, [tag]: open }))
        }
      >
        <div
          className="note-category-row note-tag-row"
          data-drop-target={dropTarget === `tag:${tag}` || undefined}
          onDragOver={(event) => {
            if (!canAssign || !draggedTab || !ready) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            setDropTarget(`tag:${tag}`);
          }}
          onDragLeave={leaveDropTarget}
          onDrop={(event) => {
            if (!canAssign || !draggedTab || !ready) return;
            event.preventDefault();
            onTagNote(draggedTab, tag);
            setExpandedTags((items) => ({ ...items, [tag]: true }));
            endDrag();
          }}
        >
          {category ? (
            <ContextMenu.Root>
              <ContextMenu.Trigger render={trigger} />
              <ContextMenu.Portal>
                <ContextMenu.Positioner className="z-50" sideOffset={4}>
                  <ContextMenu.Popup className="note-tag-menu">
                    <ContextMenu.Item
                      className="note-tag-menu-item"
                      onClick={() => onEditTag(tag)}
                    >
                      <PenLine size={14} aria-hidden="true" />
                      Customize
                    </ContextMenu.Item>
                  </ContextMenu.Popup>
                </ContextMenu.Positioner>
              </ContextMenu.Portal>
            </ContextMenu.Root>
          ) : (
            trigger
          )}
          {canAssign && !collapsed && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={tagAction}
              title={active ? tagAction : "Open a note to tag it"}
              disabled={!active || !ready}
              onClick={() => onToggleTag(tag)}
            >
              {isTagged ? <Minus size={12} /> : <Plus size={12} />}
            </Button>
          )}
        </div>
        <CollapsibleContent className="note-category-items">
          {tagged.map((item) => (
            <CategoryNote
              key={item.id}
              item={item}
              selected={item.id === active?.id}
              onOpen={onOpen}
              onKeepOpen={onKeepOpen}
            />
          ))}
          {Array.from(children.values(), renderTag)}
          {tagged.length === 0 && children.size === 0 && (
            <p className="note-sidebar-hint">No notes with this tag yet.</p>
          )}
        </CollapsibleContent>
      </Collapsible>
    );
  }

  return (
    <aside id="note-sidebar" className="note-sidebar" aria-label="Note sidebar">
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
                      `${afterMidpoint(event) ? "after" : "before"}:${item.id}`,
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
                        ? `${item.title} (${shortcutLabel(String(shortcut))})${
                            preview ? " · Preview" : ""
                          }`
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
                      if (event.key !== "ArrowUp" && event.key !== "ArrowDown")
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
        <section className="note-tag-section" aria-label="Tags">
          <div className="note-sidebar-heading note-categories-heading">
            <h2>Tags</h2>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Add tag"
              title={`Add tag (${shortcutLabel("Shift+A")})`}
              onClick={onAddCategory}
            >
              <Plus size={16} />
            </Button>
          </div>
          <div className="note-categories">
            {Array.from(tagTree.values(), renderTag)}
          </div>
        </section>
      </div>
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
                Choose a color and icon for{" "}
                {editing.automatic ? editing.tag.slice(1) : editing.tag}.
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
                  Remove from sidebar
                </Button>
              )}
              <Button onClick={() => onEditTag(null)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </aside>
  );
}
