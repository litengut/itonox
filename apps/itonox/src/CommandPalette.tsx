import { CommandInput, createCommandController } from "@ui-sdk/react/command";
import { ArrowDown, ArrowUp, FileText, PenLine, Search } from "lucide-react";
import {
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ElementType,
} from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandItem,
  CommandList,
} from "./components/ui/command";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./components/ui/dialog";
import { Kbd } from "./components/ui/kbd";
import {
  elementText,
  preview,
  searchNotes,
  tagSearchName,
  type Note,
} from "./notes";
import { tagColors, tagIcons, tagPalette, type Category } from "./NoteSidebar";

function tagHighlightColor(name: string) {
  let hash = 0;
  for (const character of name) {
    hash = (Math.imul(hash, 31) + character.codePointAt(0)!) >>> 0;
  }
  const color = tagColors[tagPalette[hash % tagPalette.length]];
  return `var(--color-${color.slice(3)})`;
}

const commandGroups = [
  "Quick actions",
  "Current note",
  "Canvas",
  "Workspace",
  "Tags",
  "Codex",
  "Settings and sync",
] as const;

export type LayoutCommand = {
  group: typeof commandGroups[number];
  label: string;
  icon: ElementType;
  run: () => void;
  shortcut?: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  commands: LayoutCommand[];
  notes: Note[];
  categories: Category[];
  onOpenNote: (id: string, elementId?: string) => void;
  shortcutLabel: (shortcut: string) => string;
};

export function CommandPalette({
  open,
  onOpenChange,
  query,
  onQueryChange,
  commands,
  notes,
  categories,
  onOpenNote,
  shortcutLabel,
}: Props) {
  const [controller] = useState(createCommandController);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const highlightsRef = useRef<HTMLDivElement>(null);
  const tags = useMemo(
    () =>
      new Map(
        categories.map((category) => [tagSearchName(category.tag), category]),
      ),
    [categories],
  );
  const tagTerms = [...query.matchAll(/\S+/g)].filter(
    ([term]) =>
      (term.startsWith("#") && term.length > 1) || tags.has(term.toLowerCase()),
  );
  const lastTag = tagTerms.at(-1);
  function syncHighlights() {
    if (highlightsRef.current && inputRef.current) {
      highlightsRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  }
  useLayoutEffect(syncHighlights, [open, query]);
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const noteResults = useMemo(
    () => (open ? searchNotes(notes, query) : []),
    [notes, open, query],
  );
  const visibleNotes = searching ? noteResults : noteResults.slice(0, 4);
  const matches = commands.filter(({ label }) =>
    words.every((word) => label.toLowerCase().includes(word)),
  );

  const canSelect =
    visibleNotes.some(({ note }) => highlighted === `note ${note.id}`) ||
    matches.some(({ label }) => highlighted === `command ${label}`);

  const notesGroup = visibleNotes.length > 0 && (
    <CommandGroup>
      <CommandGroupLabel>
        {searching ? "Notes" : "Recently updated"}
      </CommandGroupLabel>
      {visibleNotes.map(({ note, match }) => {
        const Icon = note.kind === "canvas" ? PenLine : FileText;
        const snippet = match ? elementText(match) : preview(note);
        return (
          <CommandItem
            key={note.id}
            aria-label={note.title}
            value={`note ${note.id}`}
            onSelect={() => {
              onOpenChange(false);
              onOpenNote(note.id, searching ? match?.id : undefined);
            }}
          >
            <span className="palette-item-icon">
              <Icon aria-hidden="true" />
            </span>
            <span className="palette-item-copy">
              <span className="palette-item-title">{note.title}</span>
              {snippet && (
                <small className="palette-item-detail">{snippet}</small>
              )}
            </span>
            <span className="palette-item-kind">
              {note.kind === "canvas" ? "Canvas" : "Markdown"}
            </span>
          </CommandItem>
        );
      })}
    </CommandGroup>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="palette"
        showCloseButton={false}
        initialFocus="#itonox-command-input"
      >
        <DialogTitle className="sr-only">Commands and note search</DialogTitle>
        <DialogDescription className="sr-only">
          Search notes or run a command.
        </DialogDescription>
        <Command
          controller={controller}
          autoHighlight
          onValueChange={setHighlighted}
          filter={false}
          query={query}
          onQueryChange={onQueryChange}
        >
          <div className="palette-search">
            <Search size={18} aria-hidden="true" />
            <div className="palette-input-wrap">
              <div
                ref={highlightsRef}
                className="palette-input-highlights"
                aria-hidden="true"
              >
                {tagTerms.map(([term], index) => {
                  const start = tagTerms[index].index;
                  const name = term.replace(/^#/, "").toLowerCase();
                  const category = tags.get(name);
                  const Icon = category && tagIcons[category.icon];
                  const previous = tagTerms[index - 1];
                  const from = previous
                    ? previous.index + previous[0].length
                    : 0;
                  return (
                    <Fragment key={start}>
                      {query.slice(from, start)}
                      <mark
                        style={
                          {
                            "--palette-tag-color": tagHighlightColor(name),
                          } as CSSProperties
                        }
                      >
                        {term}
                        {Icon && (
                          <Icon
                            aria-hidden="true"
                            data-tag-icon={category.icon}
                          />
                        )}
                      </mark>
                    </Fragment>
                  );
                })}
                {query.slice(lastTag ? lastTag.index + lastTag[0].length : 0)}
              </div>
              <CommandInput
                ref={inputRef}
                id="itonox-command-input"
                className="palette-input"
                aria-label="Search notes and commands"
                placeholder="Search commands and notes…"
                onScroll={syncHighlights}
              />
            </div>
          </div>
          {matches.length === 0 && visibleNotes.length === 0 && (
            <CommandEmpty>
              <strong>No matches</strong>
              <span>Try a different note title, tag, or command.</span>
            </CommandEmpty>
          )}
          <CommandList>
            {searching && notesGroup}
            {commandGroups.map((group) => {
              const items = matches.filter(
                (command) => command.group === group,
              );
              return (
                <Fragment key={group}>
                  {items.length > 0 && (
                    <CommandGroup>
                      <CommandGroupLabel>
                        {group === "Quick actions" ? "Actions" : group}
                      </CommandGroupLabel>
                      {items.map((command) => (
                        <CommandItem
                          key={command.label}
                          aria-label={command.label}
                          value={`command ${command.label}`}
                          onSelect={() => {
                            onOpenChange(false);
                            command.run();
                          }}
                        >
                          <span className="palette-item-icon">
                            <command.icon aria-hidden="true" />
                          </span>
                          <span className="palette-item-copy palette-item-title">
                            {command.label}
                          </span>
                          {command.shortcut && (
                            <Kbd>{shortcutLabel(command.shortcut)}</Kbd>
                          )}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  )}
                  {!searching && group === "Quick actions" && notesGroup}
                </Fragment>
              );
            })}
          </CommandList>
        </Command>
        <div className="palette-footer">
          <span className="palette-key-hint" aria-hidden="true">
            <Kbd>
              <ArrowUp />
            </Kbd>
            <Kbd>
              <ArrowDown />
            </Kbd>
            Navigate
          </span>
          <button
            type="button"
            className="palette-key-hint"
            onClick={() => controller.run()}
            disabled={!canSelect}
          >
            <Kbd aria-hidden="true">Enter</Kbd>
            Select
          </button>
          <DialogClose
            className="palette-key-hint"
            aria-label="Close command palette"
          >
            <Kbd aria-hidden="true">Esc</Kbd>
            Close
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
