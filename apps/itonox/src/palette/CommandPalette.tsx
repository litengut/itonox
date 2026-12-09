/** @jsxImportSource @solidjs/web */
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  createCommandController,
} from "@ui-sdk/solid/command";
import { ArrowDown, ArrowUp, FileText, PenLine, Search } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "../app/context";
import { commandGroups, type LayoutCommand } from "../app/types";
import { rankSearchItems, searchTerms } from "../fuzzySearch";
import {
  elementText,
  preview,
  searchNotes,
  tagSearchName,
} from "../notes";
import {
  defaultTagColor,
  tagColorClass,
  tagColorValue,
  tagForeground,
  tagIcons,
  type TagIcon,
} from "../sidebarModel";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Kbd, shortcutLabel } from "../ui/Kbd";
import "./palette.css";

/** The text typed after a scoped command's label, or null outside it. */
function scopedQuery(query: string, label: string) {
  const text = query.trimStart();
  if (!text.toLowerCase().startsWith(label.toLowerCase())) return null;
  const rest = text.slice(label.length);
  if (rest && !/^[\s:]/.test(rest)) return null;
  return rest.replace(/^[\s:]+/, "");
}

type Segment = { text: string; color?: string; icon?: TagIcon };

type Section =
  | { kind: "commands"; label: string; commands: LayoutCommand[] }
  | { kind: "notes"; label: string };

/** Zen's floating URL bar: search notes and run commands. */
export function CommandPalette() {
  const app = useApp();
  const controller = createCommandController();
  const [highlighted, setHighlighted] = createSignal<string | null>(null);
  let input!: HTMLInputElement;
  let highlights!: HTMLDivElement;

  const query = () => app.paletteQuery();
  const tags = createMemo(() => {
    if (!app.paletteOpen()) return new Map();
    return new Map(
      app.categories().map((category) => [tagSearchName(category.tag), category]),
    );
  });

  /** The query split into plain text and tag terms, for the highlight overlay. */
  const segments = createMemo<Segment[]>(() => {
    if (!app.paletteOpen()) return [];
    const text = query();
    const known = tags();
    const result: Segment[] = [];
    let from = 0;
    for (const match of text.matchAll(/\S+/g)) {
      const term = match[0];
      const isTag =
        (term.startsWith("#") && term.length > 1) || known.has(term.toLowerCase());
      if (!isTag) continue;
      if (match.index > from) result.push({ text: text.slice(from, match.index) });
      const name = term.replace(/^#/, "").toLowerCase();
      const category = known.get(name);
      result.push({
        text: term,
        color: tagColorValue(category?.color ?? defaultTagColor(name)),
        icon: category?.icon,
      });
      from = match.index + term.length;
    }
    if (from < text.length) result.push({ text: text.slice(from) });
    return result;
  });

  const syncHighlights = () => {
    if (highlights && input) highlights.scrollLeft = input.scrollLeft;
  };

  const words = createMemo(() => searchTerms(query()));
  const searching = () => words().length > 0;

  const scope = createMemo(() => {
    if (!app.paletteOpen()) return undefined;
    for (const command of app.commands()) {
      const rest = command.options && scopedQuery(query(), command.label);
      if (rest != null) return { command, query: rest };
    }
    return undefined;
  });

  const noteResults = createMemo(() => {
    if (!app.paletteOpen() || scope()) return [];
    // Time tags (opened:today, …) depend on these too.
    app.openedBucket();
    app.today();
    return searchNotes(app.notes(), query());
  });
  const visibleNotes = () =>
    searching() ? noteResults() : noteResults().slice(0, 4);

  const matches = createMemo(() => {
    if (!app.paletteOpen()) return [];
    const current = scope();
    return current
      ? rankSearchItems(
          current.command.options!,
          searchTerms(current.query),
          ({ label }) => label,
        )
      : rankSearchItems(app.commands(), words(), ({ label }) => label);
  });

  const sections = createMemo<Section[]>(() => {
    if (!app.paletteOpen()) return [];
    const current = scope();
    if (current)
      return matches().length
        ? [{ kind: "commands", label: current.command.label, commands: matches() }]
        : [];
    const result: Section[] = [];
    const notes: Section | null = visibleNotes().length
      ? { kind: "notes", label: searching() ? "Notes" : "Recently updated" }
      : null;
    for (const group of commandGroups) {
      const commands = matches().filter((command) => command.group === group);
      if (commands.length)
        result.push({
          kind: "commands",
          label: group === "Quick actions" ? "Actions" : group,
          commands,
        });
      if (!searching() && group === "Quick actions" && notes) result.push(notes);
    }
    if (searching() && notes) result.push(notes);
    return result;
  });

  const canSelect = () =>
    visibleNotes().some(({ note }) => highlighted() === `note ${note.id}`) ||
    matches().some(({ label }) => highlighted() === `command ${label}`);

  /** Complete a scoped command's label so its options are listed. */
  function enterScope(command: LayoutCommand) {
    app.setPaletteQuery(`${command.label}: `);
    input.focus();
  }

  function CommandRow(props: { command: LayoutCommand }) {
    const hasOptions = () => !!props.command.options && !scope();
    return (
      <CommandItem
        aria-label={props.command.label}
        value={`command ${props.command.label}`}
        onSelect={() => {
          if (hasOptions()) {
            enterScope(props.command);
            return;
          }
          app.setPaletteOpen(false);
          props.command.run();
        }}
      >
        <span
          class={
            props.command.color
              ? `palette-item-icon palette-item-tag ${tagColorClass(props.command.color)} ${tagForeground(props.command.color)}`
              : "palette-item-icon"
          }
        >
          <Icon icon={props.command.icon} size={props.command.color ? 12 : 16} />
        </span>
        <span class="palette-item-copy palette-item-title">
          {props.command.label}
          {hasOptions() ? "…" : ""}
        </span>
        <Show
          when={!hasOptions()}
          fallback={<Kbd class="palette-hint-kbd">Tab</Kbd>}
        >
          <Show when={props.command.shortcutLabel}>
            {(label) => <Kbd>{label()}</Kbd>}
          </Show>
          <Show when={!props.command.shortcutLabel && props.command.shortcut}>
            {(shortcut) => <Kbd>{shortcutLabel(shortcut())}</Kbd>}
          </Show>
        </Show>
      </CommandItem>
    );
  }

  return (
    <Dialog
      open={app.paletteOpen()}
      onOpenChange={(open) => app.setPaletteOpen(open)}
    >
      <DialogContent class="palette" initialFocus="#itonox-command-input">
        <DialogTitle class="sr-only">Commands and note search</DialogTitle>
        <DialogDescription class="sr-only">
          Search notes or run a command.
        </DialogDescription>
        <Command
          controller={controller}
          autoHighlight
          filter={false}
          onValueChange={(value) => setHighlighted(value)}
          query={query()}
          onQueryChange={(next) => app.setPaletteQuery(next)}
        >
          <div class="palette-search">
            <Icon icon={Search} size={18} />
            <div class="palette-input-wrap">
              <div
                ref={(el) => (highlights = el)}
                class="palette-input-highlights"
                aria-hidden="true"
              >
                <For each={segments()}>
                  {(segment) => (
                    <Show when={segment.color} fallback={segment.text}>
                      <mark style={{ "--palette-tag-color": segment.color }}>
                        {segment.text}
                        <Show when={segment.icon}>
                          {(name) => (
                            <Icon icon={tagIcons[name()]} size={12} />
                          )}
                        </Show>
                      </mark>
                    </Show>
                  )}
                </For>
              </div>
              <CommandInput
                ref={(el: HTMLInputElement) => (input = el)}
                id="itonox-command-input"
                class="palette-input"
                aria-label="Search notes and commands"
                placeholder="Search commands and notes…"
                onInput={() => queueMicrotask(syncHighlights)}
                onScroll={syncHighlights}
                onKeyDown={(event: KeyboardEvent) => {
                  if (event.key !== "Tab" || event.shiftKey || scope()) return;
                  const value = controller.getValue();
                  const command = matches().find(
                    ({ label }) => value === `command ${label}`,
                  );
                  if (!command?.options) return;
                  event.preventDefault();
                  enterScope(command);
                }}
              />
            </div>
          </div>
          <Show when={sections().length === 0}>
            <CommandEmpty>
              <strong>No matches</strong>
              <span>Try a different note title, tag, or command.</span>
            </CommandEmpty>
          </Show>
          <CommandList>
            <For each={sections()} keyed={(section) => `${section.kind} ${section.label}`}>
              {(section) => (
                <CommandGroup>
                  <CommandGroupLabel>{section().label}</CommandGroupLabel>
                  <Show
                    when={(() => {
                      const value = section();
                      return value.kind === "commands" ? value : undefined;
                    })()}
                    fallback={
                      <For each={visibleNotes()} keyed={({ note }) => note.id}>
                        {(result) => (
                          <CommandItem
                            aria-label={result().note.title}
                            value={`note ${result().note.id}`}
                            onSelect={() => {
                              const { note, match } = result();
                              app.setPaletteOpen(false);
                              app.open(note.id, searching() ? match?.id : undefined);
                            }}
                          >
                            <span class="palette-item-icon">
                              <Icon
                                icon={result().note.kind === "canvas" ? PenLine : FileText}
                                size={16}
                              />
                            </span>
                            <span class="palette-item-copy">
                              <span class="palette-item-title">
                                {result().note.title}
                              </span>
                              <Show
                                when={
                                  result().match
                                    ? elementText(result().match!)
                                    : preview(result().note)
                                }
                              >
                                {(snippet) => (
                                  <small class="palette-item-detail">{snippet()}</small>
                                )}
                              </Show>
                            </span>
                            <span class="palette-item-kind">
                              {result().note.kind === "canvas" ? "Canvas" : "Markdown"}
                            </span>
                          </CommandItem>
                        )}
                      </For>
                    }
                  >
                    {(group) => (
                      <For each={group().commands} keyed={(command) => command.label}>
                        {(command) => <CommandRow command={command()} />}
                      </For>
                    )}
                  </Show>
                </CommandGroup>
              )}
            </For>
          </CommandList>
        </Command>
        <div class="palette-footer">
          <span class="palette-key-hint" aria-hidden="true">
            <Kbd>
              <Icon icon={ArrowUp} size={11} />
            </Kbd>
            <Kbd>
              <Icon icon={ArrowDown} size={11} />
            </Kbd>
            Navigate
          </span>
          <button
            type="button"
            class="palette-key-hint"
            onClick={() => controller.run()}
            disabled={!canSelect()}
          >
            <Kbd>Enter</Kbd>
            Select
          </button>
          <DialogClose class="palette-key-hint" aria-label="Close command palette">
            <Kbd>Esc</Kbd>
            Close
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
