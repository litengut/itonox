import { useEffect, useMemo, useRef } from "react";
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

export type Category = { tag: string; color: TagColor; icon: TagIcon };
type TagAppearance = Partial<Pick<Category, "color" | "icon">>;
export const tagPalette = Object.keys(tagColors) as TagColor[];

type Props = {
  tabs: Note[];
  notes: Note[];
  active?: Note;
  categories: Category[];
  editingTag: string | null;
  onEditTag: (tag: string | null) => void;
  shortcutLabel: (shortcut: string) => string;
  ready: boolean;
  onOpen: (id: string) => void;
  onClose: (id: string) => void;
  onGrid: () => void;
  onCreate: () => void;
  onAddCategory: () => void;
  onRemoveCategory: (tag: string) => void;
  onSetAppearance: (tag: string, appearance: TagAppearance) => void;
  onToggleTag: (tag: string) => void;
};

function CategoryNote({
  item,
  selected,
  onOpen,
}: {
  item: Note;
  selected: boolean;
  onOpen: Props["onOpen"];
}) {
  const Icon = item.kind === "canvas" ? PenLine : FileText;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="note-category-item"
      aria-current={selected ? "page" : undefined}
      title={item.title}
      onClick={() => onOpen(item.id)}
    >
      <Icon size={13} aria-hidden="true" />
      <span>{item.title}</span>
    </Button>
  );
}

export function NoteSidebar({
  tabs,
  notes,
  active,
  categories,
  editingTag,
  onEditTag,
  shortcutLabel,
  ready,
  onOpen,
  onClose,
  onGrid,
  onCreate,
  onAddCategory,
  onRemoveCategory,
  onSetAppearance,
  onToggleTag,
}: Props) {
  const activeTab = useRef<HTMLDivElement>(null);
  const editing = categories.find(({ tag }) => tag === editingTag);

  const dateGroups = useMemo(() => {
    const groups = new Map<string, Note[]>();
    for (const item of [...notes].sort((a, b) => b.updated - a.updated)) {
      const date = noteCreationDate(item);
      const group = groups.get(date);
      if (group) group.push(item);
      else groups.set(date, [item]);
    }
    return [...groups].sort(([a], [b]) => b.localeCompare(a));
  }, [notes]);

  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active?.id]);

  return (
    <aside id="note-sidebar" className="note-sidebar" aria-label="Note sidebar">
      <div className="note-sidebar-home">
        <Button
          variant="ghost"
          className="note-sidebar-grid"
          aria-current={active ? undefined : "page"}
          aria-keyshortcuts="Meta+O Control+O"
          title="All notes (⌘O / Ctrl+O)"
          onClick={onGrid}
        >
          <span className="note-sidebar-grid-icon">
            <LayoutGrid aria-hidden="true" />
          </span>
          <span>All notes</span>
        </Button>
      </div>
      <div className="note-sidebar-body">
        <div className="note-sidebar-heading">
          <h2>Open notes</h2>
        </div>
        <nav className="note-tabs" aria-label="Open notes">
          {tabs.map((item, index) => {
            const selected = item.id === active?.id;
            const Icon = item.kind === "canvas" ? PenLine : FileText;
            const shortcut =
              index < 8 ? index + 1 : index === tabs.length - 1 ? 9 : null;
            return (
              <div
                key={item.id}
                className="note-tab"
                data-active={selected}
                ref={selected ? activeTab : undefined}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="note-tab-trigger"
                  aria-current={selected ? "page" : undefined}
                  title={
                    shortcut
                      ? `${item.title} (${shortcutLabel(String(shortcut))})`
                      : item.title
                  }
                  onClick={() => onOpen(item.id)}
                >
                  <Icon size={13} aria-hidden="true" />
                  <span>{item.title}</span>
                  {shortcut && (
                    <Kbd className="ml-auto shrink-0" aria-hidden="true">
                      {shortcutLabel(String(shortcut))}
                    </Kbd>
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Close ${item.title}`}
                  title={`Close ${item.title}`}
                  onClick={() => onClose(item.id)}
                >
                  <X size={12} />
                </Button>
              </div>
            );
          })}
          <Button
            variant="ghost"
            className="note-tab-new"
            title={`New Excalidraw canvas (${shortcutLabel("T")})`}
            disabled={!ready}
            onClick={onCreate}
          >
            <Plus aria-hidden="true" /> New note
          </Button>
        </nav>
        <div className="note-sidebar-heading note-categories-heading">
          <h2>Categories</h2>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Add tag category"
            title={`Add tag category (${shortcutLabel("Shift+A")})`}
            onClick={onAddCategory}
          >
            <Plus size={16} />
          </Button>
        </div>
        <div className="note-categories">
          <Collapsible>
            <div className="note-category-row">
              <CalendarDays
                size={16}
                className="shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <CollapsibleTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="note-category-trigger"
                  />
                }
              >
                <span>Dates</span>
                <ChevronRight size={14} aria-hidden="true" />
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent className="note-category-items">
              {dateGroups.map(([date, items]) => (
                <Collapsible key={date}>
                  <div className="note-category-row">
                    <CollapsibleTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="sm"
                          className="note-category-trigger"
                        />
                      }
                    >
                      <time dateTime={date}>{date}</time>
                      <ChevronRight size={14} aria-hidden="true" />
                    </CollapsibleTrigger>
                  </div>
                  <CollapsibleContent className="note-category-items">
                    {items.map((item) => (
                      <CategoryNote
                        key={item.id}
                        item={item}
                        selected={item.id === active?.id}
                        onOpen={onOpen}
                      />
                    ))}
                  </CollapsibleContent>
                </Collapsible>
              ))}
              {dateGroups.length === 0 && (
                <p className="note-sidebar-hint">No notes yet.</p>
              )}
            </CollapsibleContent>
          </Collapsible>
          {categories.map(({ tag, color, icon }) => {
            const Icon = tagIcons[icon];
            const tagged = notes
              .filter((item) => item.tags?.includes(tag))
              .sort((a, b) => b.updated - a.updated);
            const isTagged = active?.tags?.includes(tag);
            const tagAction = isTagged
              ? `Remove ${tag} from open note`
              : `Add ${tag} to open note`;
            return (
              <Collapsible key={tag}>
                <div className="note-category-row">
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Customize ${tag}`}
                    title={`Customize ${tag}`}
                    onClick={() => onEditTag(tag)}
                  >
                    <span className={`note-tag-icon ${tagColors[color]}`}>
                      <Icon aria-hidden="true" />
                    </span>
                  </Button>
                  <CollapsibleTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="sm"
                        className="note-category-trigger"
                      />
                    }
                    title={tag}
                  >
                    <span>{tag}</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </CollapsibleTrigger>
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
                </div>
                <CollapsibleContent className="note-category-items">
                  {tagged.map((item) => (
                    <CategoryNote
                      key={item.id}
                      item={item}
                      selected={item.id === active?.id}
                      onOpen={onOpen}
                    />
                  ))}
                  {tagged.length === 0 && (
                    <p className="note-sidebar-hint">
                      No notes with this tag yet.
                    </p>
                  )}
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </div>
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
              <Button
                variant="ghost"
                onClick={() => {
                  onRemoveCategory(editing.tag);
                  onEditTag(null);
                }}
              >
                Remove from sidebar
              </Button>
              <Button onClick={() => onEditTag(null)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </aside>
  );
}
