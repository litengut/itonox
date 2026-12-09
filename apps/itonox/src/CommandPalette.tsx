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
import { useLastOpened, useToday } from "./timeTags";
import { rankSearchItems, searchTerms } from "./fuzzySearch";
import {
  elementText,
  preview,
  searchNotes,
  tagSearchName,
  type Note,
} from "./notes";
import {
  defaultTagColor,
  tagColorClass,
  tagColorValue,
  tagForeground,
  tagIcons,
  type Category,
  type TagColor,
} from "./sidebarModel";

const commandGroups = [
  "Quick actions",
  "Current note",
  "Canvas",
  "Workspace",
  "Tags",
  "Claude",
  "Settings and sync",
] as const;

export type LayoutCommand = {
  group: typeof commandGroups[number];
  label: string;
  icon: ElementType;
  run: () => void;
  shortcut?: string;
  /** Tinted icon background, for commands that stand for a tag. */
  color?: TagColor;
  /**
   * Choices listed only once the query starts with this command's label.
   * Selecting the command, or pressing Tab on it, completes the label.
   */
  options?: LayoutCommand[];
};

/** The text typed after a scoped command's label, or null outside it. */
function scopedQuery(query: string, label: string) {
  const text = query.trimStart();
  if (!text.toLowerCase().startsWith(label.toLowerCase())) return null;
  const rest = text.slice(label.length);
  if (rest && !/^[\s:]/.test(rest)) return null;
  return rest.replace(/^[\s:]+/, "");
}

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
  const lastOpened = useLastOpened();
  const today = useToday();
  const words = searchTerms(query);
  const searching = words.length > 0;
  let scope: LayoutCommand | undefined;
  let scopeQuery = "";
  for (const command of commands) {
    const rest = command.options && scopedQuery(query, command.label);
    if (rest != null) {
      scope = command;
      scopeQuery = rest;
      break;
    }
  }
  const noteResults = useMemo(
    () => (open && !scope ? searchNotes(notes, query) : []),
    // Time tags (opened:today, …) depend on these too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, open, query, scope, lastOpened, today],
  );
  const visibleNotes = searching ? noteResults : noteResults.slice(0, 4);
  const matches = scope
    ? rankSearchItems(scope.options!, searchTerms(scopeQuery), ({ label }) => label)
    : rankSearchItems(commands, words, ({ label }) => label);

  const canSelect =
    visibleNotes.some(({ note }) => highlighted === `note ${note.id}`) ||
    matches.some(({ label }) => highlighted === `command ${label}`);

  /** Complete a scoped command's label so its options are listed. */
  function enterScope(command: LayoutCommand) {
    onQueryChange(`${command.label}: `);
    inputRef.current?.focus();
  }

  function renderCommand(command: LayoutCommand) {
    const Icon = command.icon;
    return (
      <CommandItem
        key={command.label}
        aria-label={command.label}
        value={`command ${command.label}`}
        onSelect={() => {
          if (command.options && !scope) {
            enterScope(command);
            return;
          }
          onOpenChange(false);
          command.run();
        }}
      >
        <span
          className={
            command.color
              ? `palette-item-icon palette-item-tag ${tagColorClass(command.color)} ${tagForeground(command.color)}`
              : "palette-item-icon"
          }
        >
          <Icon aria-hidden="true" />
        </span>
        <span className="palette-item-copy palette-item-title">
          {command.label}
          {command.options && !scope && "…"}
        </span>
        {command.options && !scope ? (
          <Kbd aria-hidden="true">Tab</Kbd>
        ) : (
          command.shortcut && <Kbd>{shortcutLabel(command.shortcut)}</Kbd>
        )}
      </CommandItem>
    );
  }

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
                            "--palette-tag-color": tagColorValue(
                              category?.color ?? defaultTagColor(name),
                            ),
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
                onKeyDown={(event) => {
                  if (event.key !== "Tab" || event.shiftKey || scope) return;
                  const value = controller.getValue();
                  const command = matches.find(
                    ({ label }) => value === `command ${label}`,
                  );
                  if (!command?.options) return;
                  event.preventDefault();
                  enterScope(command);
                }}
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
            {scope && matches.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel>{scope.label}</CommandGroupLabel>
                {matches.map(renderCommand)}
              </CommandGroup>
            )}
            {!scope && commandGroups.map((group) => {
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
                      {items.map(renderCommand)}
                    </CommandGroup>
                  )}
                  {!searching && group === "Quick actions" && notesGroup}
                </Fragment>
              );
            })}
            {searching && notesGroup}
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
