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
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  BookmarkPlus,
  ExternalLink,
  FileText,
  Plus,
  Search,
} from "lucide";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { hasBridge, itonox } from "@itonox/core/bridge";
import {
  visibleInPalette,
  type CommandChoice,
  type CommandSpec,
} from "@itonox/core/commands";
import { kindLabel, noteTitle, specOf } from "@itonox/core/notes";
import {
  indexSearchText,
  rankSearchItems,
  searchTerms,
} from "@itonox/query/fuzzySearch";
import { resultSnippet, type ResultGroup } from "@itonox/query/pipeline";
import { createSearchSession } from "@itonox/query/searchSession";
import { parseUnifiedQuery } from "@itonox/query/unifiedQuery";
import type { RankedNote } from "@itonox/query/semantic";
import { normalizeTag } from "@itonox/query/atoms";
import { lastOpenedSignal } from "@itonox/query/timeTags";
import { tagColorClass, tagForeground } from "@itonox/property-types/look";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@itonox/ui/Dialog";
import { Icon, type IconNode } from "@itonox/ui/Icon";
import { Kbd } from "@itonox/ui/Kbd";
import { cn } from "@itonox/ui/cn";
import { readableError } from "@itonox/ui/errors";
import { useSidebar } from "../state";
import {
  createQueryInputState,
  QueryCompletionChips,
  QueryFeedbackBar,
  QueryHighlightOverlay,
  QueryTokenPills,
} from "./QueryHighlights";

const itemIcon =
  "grid size-5 flex-none place-items-center text-surface-muted group-data-highlighted/item:text-inherit group-data-highlighted/item:opacity-80";
const itemDetail =
  "block truncate text-xs text-surface-muted group-data-highlighted/item:text-inherit group-data-highlighted/item:opacity-80";
const itemKbd = "bg-transparent text-xs text-inherit opacity-70";
const commandItem =
  "group/item flex min-h-9 cursor-default items-center gap-2.5 rounded-sm px-2.5 py-1 text-[13.5px] data-highlighted:bg-highlight";
const inputText =
  "m-0 px-0.5 py-1 text-[14px] leading-[1.45] [font-variant-ligatures:none]";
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

type Row = {
  title: string;
  icon?: IconNode;
  look?: CommandChoice["look"];
  command: CommandSpec;
  choice?: CommandChoice;
};

/**
 * True when every search term starts a word of the title ("ta" → "Add tag").
 * Only these commands go above the notes; looser matches ("o", typos) follow them.
 */
function strongTitleMatch(title: string, terms: readonly string[]) {
  const words = [...indexSearchText(title).words];
  return terms.every((term) => words.some((word) => word.startsWith(term)));
}

type FlatGroupSection = {
  key: string;
  label: string;
  count: number;
  items: RankedNote[];
};

function flattenGroups(groups: readonly ResultGroup[], prefix = ""): FlatGroupSection[] {
  const out: FlatGroupSection[] = [];
  for (const g of groups) {
    const label = prefix ? `${prefix} / ${g.label}` : g.label;
    if (g.groups.length > 0) {
      out.push(...flattenGroups(g.groups, label));
    } else {
      out.push({ key: g.key, label, count: g.count, items: g.items });
    }
  }
  return out;
}

type Section =
  | { kind: "commands"; key: string; label: string; commands: Row[] }
  | { kind: "notes"; key: string; label: string; count?: number; items: RankedNote[] };

/** Most note rows a section renders; its count still shows the full total. */
const NOTE_ROW_LIMIT = 30;
/**
 * How long typing must pause before the note search reruns. Parsing and
 * command matching stay instant; searching every note on every keystroke made
 * the input stutter.
 */
const NOTE_SEARCH_DELAY_MS = 90;

const noteRowValue = (sectionKey: string, noteId: string) =>
  `note ${sectionKey}\0${noteId}`;

function parseNoteRowId(value: string | null): string | undefined {
  if (!value?.startsWith("note ")) return undefined;
  const sep = value.indexOf("\0");
  return sep >= 0 ? value.slice(sep + 1) : value.slice(5);
}

/** Unified Cmd+K palette: same note query engine as the sidebar, plus commands and actions. */
export function CommandPalette() {
  const app = useApp();
  const sidebar = useSidebar();
  const controller = createCommandController();
  const [highlighted, setHighlighted] = createSignal<string | null>(null);

  const query = () => app.paletteQuery();

  // The note search lags the input slightly; clearing the input is instant.
  const [noteQuery, setNoteQuery] = createSignal("");
  createEffect(
    () => (app.paletteOpen() ? query() : ""),
    (next) => {
      if (!next.trim()) {
        setNoteQuery(next);
        return;
      }
      const timer = setTimeout(() => setNoteQuery(next), NOTE_SEARCH_DELAY_MS);
      return () => clearTimeout(timer);
    },
  );

  const session = createSearchSession({
    query: noteQuery,
    notes: app.notes,
    catalog: app.properties,
    semantic: hasBridge() ? itonox.semantic : undefined,
    opened: () => {
      app.openedBucket();
      return lastOpenedSignal();
    },
    today: app.today,
    parseOptions: { allowCommandPrefix: true },
  });

  // Parsed from the live input (pills, highlights, command matching); the
  // session parses the delayed query for note results.
  const parsed = createMemo(() =>
    parseUnifiedQuery(query(), app.properties, { allowCommandPrefix: true }),
  );
  const pipeline = session.pipeline;
  const commandMode = () => parsed().commandMode;
  const searching = () => query().trim().length > 0;
  const searchingNotes = () => noteQuery().trim().length > 0;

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
    if (!app.paletteOpen() || commandMode()) return undefined;
    for (const command of listed()) {
      const rest = command.choices && scopedQuery(query(), command.title);
      if (rest != null) return { command, query: rest };
    }
    return undefined;
  });

  const editor = createQueryInputState({
    query,
    setQuery: app.setPaletteQuery,
    parsed,
    catalog: app.properties,
    tagOptions: app.tagOptions,
    enabled: () => app.paletteOpen() && !commandMode() && !scope(),
  });

  // Whoever opens the palette sets its query first (empty for Cmd+K, a tag or
  // saved query from the sidebar menu); start typing after it.
  let wasOpen = false;
  createEffect(
    () => app.paletteOpen(),
    (open) => {
      if (open && !wasOpen) editor.setCaret(query().length);
      wasOpen = open;
    },
  );

  const commandTerms = createMemo(() => {
    const p = parsed();
    if (p.commandMode) return searchTerms(p.commandQuery);
    // Keep structured filters/modifiers out of command title matching
    return p.hasStructuredFilter || p.modifiers.sorts.length || p.modifiers.groups.length
      ? p.textTerms
      : searchTerms(query());
  });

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
    const p = parsed();
    // If query is purely structured filters (no text and not command mode), don't clutter with unrelated commands
    if (
      !p.commandMode &&
      searching() &&
      p.textTerms.length === 0 &&
      (p.hasStructuredFilter || p.modifiers.groups.length > 0 || p.modifiers.sorts.length > 0)
    ) {
      return [];
    }
    const rows = listed().map(
      (command): Row => ({ title: command.title, icon: command.icon, command }),
    );
    return rankSearchItems(rows, commandTerms(), ({ title }) => title);
  });

  const visibleNoteResults = createMemo<RankedNote[]>(() => {
    if (!app.paletteOpen() || scope() || commandMode()) return [];
    const res = pipeline().results;
    return res.slice(0, searchingNotes() ? NOTE_ROW_LIMIT : 6);
  });

  const noteSections = createMemo<Section[]>(() => {
    if (!app.paletteOpen() || scope() || commandMode()) return [];
    const pipe = pipeline();
    if (searchingNotes() && pipe.groups.length > 0) {
      return flattenGroups(pipe.groups).map((g) => ({
        kind: "notes" as const,
        key: `group:${g.key}`,
        label: g.label,
        count: g.count,
        items: g.items.slice(0, NOTE_ROW_LIMIT),
      }));
    }
    const items = visibleNoteResults();
    if (!items.length) return [];
    return [
      {
        kind: "notes",
        key: "notes",
        label: searchingNotes() ? "Notes" : "Recently opened",
        count: searchingNotes() ? pipe.totalUnique : undefined,
        items,
      },
    ];
  });

  // Keep highlighted note stable by ID when delayed semantic matches update ranking.
  createEffect(
    () => visibleNoteResults().map((r) => r.note.id),
    (ids) => {
      const current = highlighted();
      const id = parseNoteRowId(current);
      if (id && ids.includes(id)) {
        queueMicrotask(() => controller.setValue?.(current!));
      }
    },
  );

  const sections = createMemo<Section[]>(() => {
    if (!app.paletteOpen()) return [];
    const current = scope();
    if (current)
      return matches().length
        ? [
            {
              kind: "commands",
              key: `scope:${current.command.id}`,
              label: current.command.title,
              commands: matches(),
            },
          ]
        : [];
    const result: Section[] = [];
    const notes = noteSections();
    const categories = [
      ...categoryOrder,
      ...new Set(
        matches()
          .map((row) => row.command.category ?? "Workspace")
          .filter((name) => !categoryOrder.includes(name)),
      ),
    ];
    const pushCommands = (rows: Row[], keyPrefix: string) => {
      for (const group of categories) {
        const commands = rows.filter(
          (row) => (row.command.category ?? "Workspace") === group,
        );
        if (commands.length)
          result.push({
            kind: "commands",
            key: `${keyPrefix}:${group}`,
            label: group === "Quick actions" ? "Actions" : group,
            commands,
          });
        if (!searching() && group === "Quick actions") result.push(...notes);
      }
    };
    if (!searching()) {
      pushCommands(matches(), "cmd");
      return result;
    }
    // While searching: strong command matches, then notes, then the rest.
    const terms = commandTerms();
    const strong = matches().filter((row) => strongTitleMatch(row.title, terms));
    const weak = matches().filter((row) => !strong.includes(row));
    pushCommands(strong, "cmd");
    result.push(...notes);
    pushCommands(weak, "cmd-more");
    return result;
  });

  const canSaveQuery = () =>
    !!sidebar &&
    !commandMode() &&
    !scope() &&
    !sidebar.exactCustom() &&
    sidebar.canSaveExpression(query());

  /** Extension queries (synced sources and the like) the input names. */
  const customMatches = () =>
    !sidebar || commandMode() || scope() ? [] : sidebar.customMatches();

  function saveCurrentQuery() {
    if (!canSaveQuery() || !sidebar) return;
    const expression = query().trim();
    if (sidebar.saveQueryExpression(expression)) {
      app.setMessage(`Saved query “${expression}”`);
    }
    editor.focusInput();
  }

  const selectedNote = createMemo(() => {
    const id = parseNoteRowId(highlighted());
    if (!id) return undefined;
    return visibleNoteResults().find((r) => r.note.id === id);
  });

  const canSelect = () =>
    !!selectedNote() ||
    matches().some(({ title }) => highlighted() === `command ${title}`);

  function enterScope(command: CommandSpec) {
    app.setPaletteQuery(`${command.title}: `);
    editor.focusInput();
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
          <Show when={props.row.icon}>
            {(icon) => <Icon icon={icon()} size={color() ? 12 : 16} />}
          </Show>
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
        class="top-[16vh] max-h-[calc(100vh-16vh-24px)] w-[min(660px,calc(100vw-32px))] translate-y-0 gap-0 overflow-hidden rounded-xl bg-popover p-0 text-popover-fg backdrop-blur-[28px] backdrop-saturate-[1.7] [transition:opacity_140ms_var(--ease-out),scale_220ms_var(--ease-spring)] data-starting-style:scale-97 data-ending-style:scale-97"
        initialFocus="#itonox-command-input"
      >
        <DialogTitle class="sr-only">Queries, notes and commands</DialogTitle>
        <DialogDescription class="sr-only">
          Search notes with tags, properties, and text, or prefix with &gt; for commands.
        </DialogDescription>
        <Command
          class="flex min-h-0 flex-col bg-transparent text-inherit"
          controller={controller}
          autoHighlight
          filter={false}
          onValueChange={(value) => setHighlighted(value)}
          query={editor.inputText()}
          onQueryChange={(next) => editor.setInputText(next)}
        >
          <div class="flex flex-col gap-2 px-5 py-3.5 text-surface-muted">
            <div class="flex items-center gap-3">
              <Icon icon={Search} size={18} class="flex-none" />
              <div
                class="flex min-w-0 flex-1 basis-0 flex-wrap items-center gap-1.5"
                onClick={() => editor.focusInput()}
              >
                <QueryTokenPills
                  pills={editor.pills()}
                  tagsByName={editor.tagsByName()}
                  onRemove={editor.removePill}
                />
                <div class="relative min-w-[80px] flex-1 basis-[80px]">
                  <QueryHighlightOverlay
                    ref={editor.setHighlightsRef}
                    raw={editor.inputText()}
                    tokens={editor.inputTokens()}
                    tagsByName={editor.tagsByName()}
                    class={inputText}
                  />
                  <CommandInput
                    ref={(el: HTMLInputElement) => editor.setInputRef(el)}
                    id="itonox-command-input"
                    class={cn(
                      inputText,
                      "relative box-border block w-full max-w-none bg-transparent text-transparent caret-popover-fg shadow-none outline-none placeholder:text-fg-faint placeholder:opacity-100 forced-colors:text-popover-fg",
                    )}
                    aria-label="Search notes, queries, and commands"
                    placeholder={
                      editor.pills().length > 0
                        ? "Add filter or search text…"
                        : "Search notes, #tags, properties, or > commands…"
                    }
                    onInput={() => queueMicrotask(editor.syncHighlights)}
                    onClick={editor.syncHighlights}
                    onKeyUp={editor.syncHighlights}
                    onScroll={editor.syncHighlights}
                    onKeyDown={(event: KeyboardEvent) => {
                      if (event.key === "Backspace") {
                        if (editor.popLastPill()) {
                          event.preventDefault();
                          return;
                        }
                      }
                      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                        const hit = selectedNote();
                        if (hit) {
                          event.preventDefault();
                          app.setPaletteOpen(false);
                          app.open(hit.note.id, searching() ? hit.match?.id : undefined, true);
                          return;
                        }
                      }
                      if (event.key === " ") {
                        if (editor.consumeSpace()) {
                          event.preventDefault();
                        }
                        return;
                      }
                      if (event.key !== "Tab" || scope()) return;
                      if (editor.activeCompletionIndex() >= 0) {
                        if (editor.cycleCompletion(event.shiftKey ? -1 : 1)) {
                          event.preventDefault();
                          return;
                        }
                      }
                      if (!event.shiftKey) {
                        const value = controller.getValue();
                        const row = matches().find(({ title }) => value === `command ${title}`);
                        if (row?.command.choices) {
                          event.preventDefault();
                          enterScope(row.command);
                          return;
                        }
                      }
                      if (editor.cycleCompletion(event.shiftKey ? -1 : 1)) {
                        event.preventDefault();
                      }
                    }}
                  />
                </div>
              </div>
              <Show when={session.semanticPending()}>
                <span class="flex-none text-[11px] text-purple-400">Semantic…</span>
              </Show>
              <Show when={canSaveQuery()}>
                <button
                  type="button"
                  class="inline-flex h-7 flex-none items-center gap-1.5 rounded-md bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-[filter,scale] hover:brightness-115 active:scale-96"
                  onClick={saveCurrentQuery}
                  title="Save query in the current space"
                >
                  <Icon icon={BookmarkPlus} size={13} />
                  Save query
                </button>
              </Show>
            </div>
            <QueryFeedbackBar
              activeToken={editor.activeToken()}
              diagnostics={parsed().diagnostics}
              onApplyFix={editor.applyFix}
            />
            <QueryCompletionChips
              completions={editor.displayedCompletions()}
              activeIndex={editor.activeCompletionIndex()}
              tagsByName={editor.tagsByName()}
              onSelect={editor.applyCompletion}
            />
            <Show when={customMatches().length}>
              <div class="flex flex-wrap gap-1.5" aria-label="Custom queries">
                <For each={customMatches()} keyed={(entry) => entry.folder.expression}>
                  {(entry) => (
                    <button
                      type="button"
                      class="inline-flex h-6 max-w-full items-center gap-1.5 rounded-md bg-hover px-2 text-xs font-medium text-popover-fg hover:bg-highlight"
                      title={entry().saved ? "Open query" : "Add query to this space"}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => sidebar?.openCustom(entry().folder)}
                    >
                      <Icon icon={entry().saved ? Bookmark : Plus} size={12} />
                      <span class="truncate">{entry().folder.name}</span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>

          <Show when={sections().length === 0}>
            <CommandEmpty class="hidden gap-1 border-t border-separator px-5 pt-7 pb-8 text-center text-surface-muted data-empty:grid [&_strong]:text-popover-fg">
              <strong>No matches</strong>
              <span>
                {commandMode()
                  ? "No matching commands available."
                  : "Try a different phrase, #tag, property filter, or > command."}
              </span>
            </CommandEmpty>
          </Show>

          <CommandList class="max-h-[min(400px,calc(100vh-16vh-170px))] overflow-y-auto overscroll-contain border-t border-separator px-2 pt-1 pb-2 [scrollbar-width:thin] empty:hidden">
            <For each={sections()} keyed={(section) => section.key}>
              {(section) => (
                <CommandGroup class="[[data-slot=command-group]+&]:mt-1.5">
                  <CommandGroupLabel class="flex items-center justify-between px-2.5 pt-2 pb-1 text-[11.5px] font-semibold text-fg-faint">
                    <span>{section().label}</span>
                    <Show when={section().kind === "notes" && (section() as Extract<Section, { kind: "notes" }>).count !== undefined}>
                      <span class="font-normal opacity-75">
                        {(section() as Extract<Section, { kind: "notes" }>).count}
                      </span>
                    </Show>
                  </CommandGroupLabel>
                  <Show
                    when={(() => {
                      const value = section();
                      return value.kind === "commands" ? value : undefined;
                    })()}
                    fallback={
                      <For
                        each={(section() as Extract<Section, { kind: "notes" }>).items}
                        keyed={({ note }) => `${section().key}:${note.id}`}
                      >
                        {(result) => (
                          <CommandItem
                            class={commandItem}
                            aria-label={noteTitle(result().note)}
                            value={noteRowValue(section().key, result().note.id)}
                            onSelect={() => {
                              const { note, match } = result();
                              app.setPaletteOpen(false);
                              app.open(note.id, searching() ? match?.id : undefined);
                            }}
                          >
                            <span class={itemIcon}>
                              <Icon
                                icon={specOf(result().note)?.icon ?? FileText}
                                size={16}
                              />
                            </span>
                            <span class="min-w-0 flex-1 basis-0">
                              <span class="block truncate">
                                {noteTitle(result().note)}
                              </span>
                              <Show when={resultSnippet(result())}>
                                {(snippet) => (
                                  <small class={itemDetail}>{snippet()}</small>
                                )}
                              </Show>
                            </span>
                            <span class="text-xs text-surface-muted group-data-highlighted/item:text-inherit group-data-highlighted/item:opacity-80 max-[420px]:hidden">
                              {kindLabel(String(result().note.properties.kind ?? ""))}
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

        <div class="flex min-h-[38px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-separator px-4 py-1.5 text-xs text-surface-muted">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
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
            <Show when={selectedNote()}>
              {(hit) => (
                <button
                  type="button"
                  class={keyHint}
                  title="Open in new tab (⌘Enter)"
                  onClick={() => {
                    app.setPaletteOpen(false);
                    app.open(hit().note.id, searching() ? hit().match?.id : undefined, true);
                  }}
                >
                  <Icon icon={ExternalLink} size={12} />
                  New tab
                </button>
              )}
            </Show>
            <DialogClose class={keyHint} aria-label="Close command palette">
              <Kbd>Esc</Kbd>
              Close
            </DialogClose>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
