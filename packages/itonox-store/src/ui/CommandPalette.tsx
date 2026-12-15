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
import { ArrowDown, ArrowUp, Blocks, FileText, PenLine, Search } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import {
  visibleInPalette,
  type CommandChoice,
  type CommandSpec,
} from "@itonox/core/commands";
import { normalizeTag } from "@itonox/properties/tagQuery";
import { readableError } from "@itonox/ui/errors";
import type { IconNode } from "@itonox/ui/Icon";
import { rankSearchItems, searchTerms } from "@itonox/properties/fuzzySearch";
import { elementText, noteKindLabels, preview, tagSearchName } from "@itonox/notes";
import { searchNotes } from "@itonox/properties/noteSearch";
import {
  defaultTagColor,
  tagColorClass,
  tagColorValue,
  tagForeground,
  tagIcons,
  type TagIcon,
} from "@itonox/properties/sidebarModel";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@itonox/ui/Dialog";
import { Icon } from "@itonox/ui/Icon";
import { cn } from "@itonox/ui/cn";
import { Kbd } from "@itonox/ui/Kbd";

const itemIcon =
  "grid size-5 flex-none place-items-center text-surface-muted group-data-highlighted/item:text-inherit group-data-highlighted/item:opacity-80";
const itemDetail =
  "block truncate text-xs text-surface-muted group-data-highlighted/item:text-inherit group-data-highlighted/item:opacity-80";
const itemKbd = "bg-transparent text-xs text-inherit opacity-70";
const commandItem =
  "group/item flex min-h-9 cursor-default items-center gap-2.5 rounded-md px-2.5 py-1 text-[13.5px] data-highlighted:bg-accent data-highlighted:text-accent-fg";
const inputText = "m-0 px-0.5 py-1 text-[17px] leading-[1.4] [font-variant-ligatures:none]";
const keyHint =
  "inline-flex items-center gap-[5px] rounded-sm bg-transparent px-1 py-0.5 enabled:hover:bg-hover enabled:hover:text-popover-fg disabled:opacity-50";


/** The text typed after a scoped command's label, or null outside it. */
function scopedQuery(query: string, label: string) {
  const text = query.trimStart();
  if (!text.toLowerCase().startsWith(label.toLowerCase())) return null;
  const rest = text.slice(label.length);
  if (rest && !/^[\s:]/.test(rest)) return null;
  return rest.replace(/^[\s:]+/, "");
}

type Segment = { text: string; color?: string; icon?: TagIcon };

/** The palette's category order; other categories follow, in contribution order. */
const categoryOrder = [
  "Quick actions",
  "Current tab",
  "Current note",
  "Canvas",
  "Spaces",
  "Workspace",
  "Tags",
  "Claude",
  "Settings and sync",
];

/** One palette line: a command, or one of a command's choices. */
type Row = {
  title: string;
  icon?: IconNode;
  look?: CommandChoice["look"];
  command: CommandSpec;
  choice?: CommandChoice;
};

type Section =
  | { kind: "commands"; label: string; commands: Row[] }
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
      app.tagOptions().map((tag) => [tagSearchName(tag.name), tag]),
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

  const listed = createMemo(() => {
    if (!app.paletteOpen()) return [];
    return app.commands
      .all()
      .filter(
        (command) =>
          visibleInPalette(command, app.commands.holds) &&
          (!command.choices || command.choices().length > 0),
      );
  });

  const scope = createMemo(() => {
    if (!app.paletteOpen()) return undefined;
    for (const command of listed()) {
      const rest = command.choices && scopedQuery(query(), command.title);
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

  const matches = createMemo<Row[]>(() => {
    if (!app.paletteOpen()) return [];
    const current = scope();
    if (current) {
      const rows = current.command.choices!().map(
        (choice): Row => ({
          title: choice.title,
          icon: choice.icon,
          look: choice.look,
          command: current.command,
          choice,
        }),
      );
      return rankSearchItems(rows, searchTerms(current.query), ({ title }) => title);
    }
    const rows = listed().map(
      (command): Row => ({ title: command.title, icon: command.icon, command }),
    );
    return rankSearchItems(rows, words(), ({ title }) => title);
  });

  const sections = createMemo<Section[]>(() => {
    if (!app.paletteOpen()) return [];
    const current = scope();
    if (current)
      return matches().length
        ? [{ kind: "commands", label: current.command.title, commands: matches() }]
        : [];
    const result: Section[] = [];
    const notes: Section | null = visibleNotes().length
      ? { kind: "notes", label: searching() ? "Notes" : "Recently updated" }
      : null;
    const categories = [
      ...categoryOrder,
      ...new Set(
        matches()
          .map((row) => row.command.category ?? "Workspace")
          .filter((name) => !categoryOrder.includes(name)),
      ),
    ];
    for (const group of categories) {
      const commands = matches().filter(
        (row) => (row.command.category ?? "Workspace") === group,
      );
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
    matches().some(({ title }) => highlighted() === `command ${title}`);

  /** Complete a scoped command's label so its options are listed. */
  function enterScope(command: CommandSpec) {
    app.setPaletteQuery(`${command.title}: `);
    input.focus();
  }

  const tint = (row: Row) => {
    if (row.look?.property !== "tags") return undefined;
    return app.tagOptionsByName().get(normalizeTag(row.look.option))?.color;
  };

  function CommandRow(props: { row: Row }) {
    const hasOptions = () => !!props.row.command.choices && !scope();
    const color = () => tint(props.row);
    const keys = () => (props.row.choice ? "" : app.commands.keyLabel(props.row.command.id));
    return (
      <CommandItem
        class={commandItem}
        aria-label={props.row.title}
        value={`command ${props.row.title}`}
        onSelect={() => {
          if (hasOptions()) {
            enterScope(props.row.command);
            return;
          }
          app.setPaletteOpen(false);
          app.commands
            .execute(props.row.command.id, props.row.choice?.args, { source: "palette" })
            .catch((error) => app.setMessage(readableError(error)));
        }}
      >
        <span
          class={
            color()
              ? cn(itemIcon, "rounded-sm", tagColorClass(color()!), tagForeground(color()!))
              : itemIcon
          }
        >
          <Show when={props.row.icon}>{(icon) => <Icon icon={icon()} size={color() ? 12 : 16} />}</Show>
        </span>
        <span class="block min-w-0 flex-1 basis-0 truncate">
          {props.row.title}
          {hasOptions() ? "…" : ""}
        </span>
        <Show when={!hasOptions()} fallback={<Kbd class={itemKbd}>Tab</Kbd>}>
          <Show when={keys()}>{(label) => <Kbd class={itemKbd}>{label()}</Kbd>}</Show>
        </Show>
      </CommandItem>
    );
  }

  return (
    <Dialog
      open={app.paletteOpen()}
      onOpenChange={(open) => app.setPaletteOpen(open)}
    >
      <DialogContent
        class="top-[16vh] max-h-[calc(100vh-16vh-24px)] w-[min(640px,calc(100vw-32px))] translate-y-0 gap-0 overflow-hidden rounded-xl bg-popover p-0 text-popover-fg backdrop-blur-[28px] backdrop-saturate-[1.7] [transition:opacity_140ms_var(--ease-out),scale_220ms_var(--ease-spring)] data-starting-style:scale-97 data-ending-style:scale-97"
        initialFocus="#itonox-command-input"
      >
        <DialogTitle class="sr-only">Commands and note search</DialogTitle>
        <DialogDescription class="sr-only">
          Search notes or run a command.
        </DialogDescription>
        <Command
          class="flex min-h-0 flex-col bg-transparent text-inherit"
          controller={controller}
          autoHighlight
          filter={false}
          onValueChange={(value) => setHighlighted(value)}
          query={query()}
          onQueryChange={(next) => app.setPaletteQuery(next)}
        >
          <div class="flex items-center gap-3 px-5 py-4 text-surface-muted">
            <Icon icon={Search} size={18} />
            <div class="relative min-w-0 flex-1 basis-0">
              <div
                ref={(el) => (highlights = el)}
                class={cn(
                  inputText,
                  "pointer-events-none absolute inset-0 overflow-hidden whitespace-pre text-transparent forced-colors:invisible",
                )}
                aria-hidden="true"
              >
                <For each={segments()}>
                  {(segment) => (
                    <Show when={segment.color} fallback={segment.text}>
                      <mark
                        class="relative rounded-[5px] bg-[color-mix(in_oklch,var(--palette-tag-color)_22%,transparent)] text-inherit outline outline-offset-1 outline-[color-mix(in_oklch,var(--palette-tag-color)_65%,transparent)] [&_svg]:absolute [&_svg]:-top-[9px] [&_svg]:end-0 [&_svg]:size-3 [&_svg]:rounded-[4px] [&_svg]:bg-[color-mix(in_oklch,var(--palette-tag-color)_40%,var(--surface))] [&_svg]:p-px [&_svg]:text-popover-fg"
                        style={{ "--palette-tag-color": segment.color }}
                      >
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
                class={cn(
                  inputText,
                  "relative box-border block w-full max-w-none bg-transparent text-popover-fg shadow-none outline-none placeholder:text-fg-faint placeholder:opacity-100",
                )}
                aria-label="Search notes and commands"
                placeholder="Search commands and notes…"
                onInput={() => queueMicrotask(syncHighlights)}
                onScroll={syncHighlights}
                onKeyDown={(event: KeyboardEvent) => {
                  if (event.key !== "Tab" || event.shiftKey || scope()) return;
                  const value = controller.getValue();
                  const row = matches().find(({ title }) => value === `command ${title}`);
                  if (!row?.command.choices) return;
                  event.preventDefault();
                  enterScope(row.command);
                }}
              />
            </div>
          </div>
          <Show when={sections().length === 0}>
            <CommandEmpty class="hidden gap-1 border-t border-separator px-5 pt-7 pb-8 text-center text-surface-muted data-empty:grid [&_strong]:text-popover-fg">
              <strong>No matches</strong>
              <span>Try a different note title, tag, or command.</span>
            </CommandEmpty>
          </Show>
          <CommandList class="max-h-[min(400px,calc(100vh-16vh-150px))] overflow-y-auto overscroll-contain border-t border-separator px-2 pt-1 pb-2 [scrollbar-width:thin] empty:hidden">
            <For each={sections()} keyed={(section) => `${section.kind} ${section.label}`}>
              {(section) => (
                <CommandGroup class="[[data-slot=command-group]+&]:mt-1.5">
                  <CommandGroupLabel class="px-2.5 pt-2 pb-1 text-[11.5px] font-semibold text-fg-faint">{section().label}</CommandGroupLabel>
                  <Show
                    when={(() => {
                      const value = section();
                      return value.kind === "commands" ? value : undefined;
                    })()}
                    fallback={
                      <For each={visibleNotes()} keyed={({ note }) => note.id}>
                        {(result) => (
                          <CommandItem
                            class={commandItem}
                            aria-label={result().note.title}
                            value={`note ${result().note.id}`}
                            onSelect={() => {
                              const { note, match } = result();
                              app.setPaletteOpen(false);
                              app.open(note.id, searching() ? match?.id : undefined);
                            }}
                          >
                            <span class={itemIcon}>
                              <Icon
                                icon={
                                  result().note.kind === "canvas"
                                    ? PenLine
                                    : result().note.kind === "interactive"
                                      ? Blocks
                                      : FileText
                                }
                                size={16}
                              />
                            </span>
                            <span class="min-w-0 flex-1 basis-0">
                              <span class="block truncate">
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
                                  <small class={itemDetail}>{snippet()}</small>
                                )}
                              </Show>
                            </span>
                            <span class="text-xs text-surface-muted group-data-highlighted/item:text-inherit group-data-highlighted/item:opacity-80 max-[420px]:hidden">
                              {noteKindLabels[result().note.kind]}
                            </span>
                          </CommandItem>
                        )}
                      </For>
                    }
                  >
                    {(group) => (
                      <For each={group().commands} keyed={(row) => row.title}>
                        {(row) => <CommandRow row={row()} />}
                      </For>
                    )}
                  </Show>
                </CommandGroup>
              )}
            </For>
          </CommandList>
        </Command>
        <div class="flex min-h-[38px] flex-wrap items-center gap-x-4 gap-y-1 border-t border-separator px-4 py-1.5 text-xs text-surface-muted">
          <span class={keyHint} aria-hidden="true">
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
            class={keyHint}
            onClick={() => controller.run()}
            disabled={!canSelect()}
          >
            <Kbd>Enter</Kbd>
            Select
          </button>
          <DialogClose class={keyHint} aria-label="Close command palette">
            <Kbd>Esc</Kbd>
            Close
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
