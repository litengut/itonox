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
import { hasBridge, nox } from "@nox/core/bridge";
import {
  visibleInPalette,
  type CommandChoice,
  type CommandSpec,
} from "@nox/core/commands";
import { kindLabel, noteTitle, specOf } from "@nox/core/notes";
import { searchTerms } from "@nox/query/fuzzySearch";
import {
  createPaletteMemory,
  matchNamed,
  matchText,
  paletteMatch,
  PALETTE_NOTE_LIMIT,
  PALETTE_SECONDARY_LIMIT,
  rankPaletteGroups,
  TYPO,
  type PaletteMatch,
} from "@nox/query/paletteRank";
import { lastActivityAt } from "@nox/query/sorting";
import { resultSnippet, type ResultGroup } from "@nox/query/pipeline";
import { createSearchSession } from "@nox/query/searchSession";
import { parseUnifiedQuery } from "@nox/query/unifiedQuery";
import type { RankedNote } from "@nox/query/semantic";
import { normalizeTag } from "@nox/query/atoms";
import { lastOpenedSignal } from "@nox/query/timeTags";
import { tagColorClass, tagForeground } from "@nox/property-types/look";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@nox/ui/Dialog";
import { Icon, type IconNode } from "@nox/ui/Icon";
import { Kbd } from "@nox/ui/Kbd";
import { cn } from "@nox/ui/cn";
import { readableError } from "@nox/ui/errors";
import { useSidebar } from "../state";
import {
  createQueryInputState,
  QueryCompletionChips,
  QueryFeedbackBar,
  QueryHighlightOverlay,
  QueryTokenPills,
} from "./QueryHighlights";
import { useServices } from "@nox/core/extensions";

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
  /** Unique; the palette remembers picks and use by it. */
  key: string;
  title: string;
  icon?: IconNode;
  look?: CommandChoice["look"];
  command: CommandSpec;
  choice?: CommandChoice;
};

/** Picks and use, remembered on this device across palette openings. */
const memory = createPaletteMemory();

const commandRow = (command: CommandSpec): Row => ({
  key: `command:${command.id}`,
  title: command.title,
  icon: command.icon,
  command,
});

/** `suggestion`: listed on its own in root search, outside its command. */
const choiceRow = (command: CommandSpec, choice: CommandChoice, suggestion = false): Row => ({
  key: `choice:${command.id}\0${choice.title}`,
  title: suggestion ? (choice.searchTitle ?? `${command.title}: ${choice.title}`) : choice.title,
  icon: choice.icon ?? command.icon,
  look: choice.look,
  command,
  choice,
});

/** Notes matched only in their text (not the title), or only semantically. */
const BODY_QUALITY = 0.6;
const SEMANTIC_QUALITY = TYPO;

type SearchItem = { type: "row"; row: Row } | { type: "note"; result: RankedNote };
type SearchGroup =
  | { kind: "commands"; key: string; label: string }
  | { kind: "notes"; key: string; label: string; count?: number };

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

/**
 * How long typing must pause before the note search reruns. Parsing and
 * command matching stay instant; searching every note on every keystroke made
 * the input stutter.
 */
const NOTE_SEARCH_DELAY_MS = 90;

/** How many of the query's best notes the palette ranks again by title. */
const NOTE_CANDIDATE_LIMIT = 100;

const noteRowValue = (sectionKey: string, noteId: string) =>
  `note ${sectionKey}\0${noteId}`;

function parseNoteRowId(value: string | null): string | undefined {
  if (!value?.startsWith("note ")) return undefined;
  const sep = value.indexOf("\0");
  return sep >= 0 ? value.slice(sep + 1) : value.slice(5);
}

/** Unified Cmd+K palette: same note query engine as the sidebar, plus commands and actions. */
export function CommandPalette() {
  const services = useServices();
  const sidebar = useSidebar();
  const controller = createCommandController();
  /** The row the arrow keys or the pointer moved to, and the text it was moved for. */
  const [chosen, setChosen] = createSignal<{ value: string | null; query: string } | null>(null);

  const query = () => services.ui.paletteQuery();

  // The note search lags the input slightly; clearing the input is instant.
  const [noteQuery, setNoteQuery] = createSignal("");
  createEffect(
    () => (services.ui.paletteOpen() ? query() : ""),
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
    notes: services.notes.all,
    catalog: services.properties,
    semantic: hasBridge() ? nox.semantic : undefined,
    opened: () => {
      services.notes.openedBucket();
      return lastOpenedSignal();
    },
    today: services.notes.today,
    parseOptions: { allowCommandPrefix: true },
  });

  // Parsed from the live input (pills, highlights, command matching); the
  // session parses the delayed query for note results.
  const parsed = createMemo(() =>
    parseUnifiedQuery(query(), services.properties, { allowCommandPrefix: true }),
  );
  const pipeline = session.pipeline;

  // The list follows the input one frame later, so a keystroke paints in the
  // input before the commands are ranked and the rows rebuilt. Fast typing
  // ranks once per frame.
  const [listQuery, setListQuery] = createSignal("");
  createEffect(
    () => (services.ui.paletteOpen() ? query() : ""),
    (next) => {
      if (!next.trim() || !services.ui.paletteOpen()) {
        setListQuery(next);
        return;
      }
      const frame = requestAnimationFrame(() => setListQuery(next));
      return () => cancelAnimationFrame(frame);
    },
  );
  const listParsed = createMemo(() =>
    listQuery() === query()
      ? parsed()
      : parseUnifiedQuery(listQuery(), services.properties, { allowCommandPrefix: true }),
  );
  const commandMode = () => parsed().commandMode;
  const searching = () => query().trim().length > 0;
  const searchingNotes = () => noteQuery().trim().length > 0;

  /** Runnable commands with their choices, read once per change (not per key). */
  const available = createMemo(() => {
    if (!services.ui.paletteOpen()) return [];
    return services.commands.all().flatMap((command) => {
      if (!visibleInPalette(command, services.commands.holds)) return [];
      const choices = command.choices?.();
      return choices && !choices.length ? [] : [{ command, choices }];
    });
  });
  const listed = createMemo(() => available().map(({ command }) => command));
  const commandRows = createMemo(() => listed().map(commandRow));
  const suggestionRows = createMemo(() =>
    available().flatMap(({ command, choices }) =>
      (choices ?? []).map((choice) => choiceRow(command, choice, true)),
    ),
  );

  const scope = createMemo(() => {
    if (!services.ui.paletteOpen() || commandMode()) return undefined;
    for (const command of listed()) {
      const rest = command.choices && scopedQuery(query(), command.title);
      if (rest != null) return { command, query: rest };
    }
    return undefined;
  });

  const editor = createQueryInputState({
    query,
    setQuery: services.ui.setPaletteQuery,
    parsed,
    catalog: services.properties,
    tagOptions: services.tags.tagOptions,
    enabled: () => services.ui.paletteOpen() && !commandMode() && !scope(),
  });

  // Whoever opens the palette sets its query first (empty for Cmd+K, a tag or
  // saved query from the sidebar menu); start typing after it.
  let wasOpen = false;
  createEffect(
    () => services.ui.paletteOpen(),
    (open) => {
      if (open && !wasOpen) editor.setCaret(query().length);
      wasOpen = open;
    },
  );

  const commandTerms = createMemo(() => {
    const p = listParsed();
    if (p.commandMode) return searchTerms(p.commandQuery);
    // Keep structured filters/modifiers out of command title matching
    return p.hasStructuredFilter || p.modifiers.sorts.length || p.modifiers.groups.length
      ? p.textTerms
      : searchTerms(listQuery());
  });

  const categoryOf = (row: Row) => row.command.category ?? "Workspace";
  const categories = createMemo(() => [
    ...categoryOrder,
    ...new Set(listed().map((command) => command.category ?? "Workspace")),
  ].filter((name, index, all) => all.indexOf(name) === index));
  const categoryLabel = (name: string) => (name === "Quick actions" ? "Actions" : name);

  const scoreRow = (row: Row, terms: readonly string[], typos: boolean): PaletteMatch | null => {
    const base = matchNamed(row.title, row.choice ? undefined : row.command.keywords, terms, {
      typos,
    });
    return base && paletteMatch(base, row.key, listQuery(), memory);
  };

  /**
   * Note scores for the current note search, worked out once per search (not
   * per keystroke) and only for the candidates the palette can show.
   */
  const noteScores = createMemo(() => {
    pipeline();
    const typed = noteQuery();
    const opened = lastOpenedSignal();
    const cache = [new Map<RankedNote, PaletteMatch>(), new Map<RankedNote, PaletteMatch>()];
    return (result: RankedNote, terms: readonly string[], typos: boolean): PaletteMatch => {
      const byTypos = cache[typos ? 1 : 0]!;
      let match = byTypos.get(result);
      if (!match) {
        const base = !terms.length
          ? { quality: 1, strong: true }
          : (matchText(noteTitle(result.note), terms, { typos }) ??
            (result.source === "semantic"
              ? { quality: SEMANTIC_QUALITY, strong: false }
              : { quality: BODY_QUALITY, strong: false }));
        match = paletteMatch(base, `note:${result.note.id}`, typed, memory, {
          lastAt: lastActivityAt(result.note, opened),
        });
        byTypos.set(result, match);
      }
      return match;
    };
  });

  /** The command's choices while its scope is open ("Customize tag: wo"). */
  const scopedRows = createMemo<Row[]>(() => {
    const current = scope();
    if (!current) return [];
    const rows = current.command.choices!().map((choice) => choiceRow(current.command, choice));
    const terms = searchTerms(current.query);
    if (!terms.length) return rows;
    const ranked = rankPaletteGroups([{ group: null, items: rows }], (row, { typos }) =>
      scoreRow(row, terms, typos),
    );
    return ranked[0]?.ranked.map(({ item }) => item) ?? [];
  });

  /** Commands grouped by category in registration order (nothing typed, or just ">"). */
  const browseSections = (withRecent: boolean): Section[] => {
    const result: Section[] = [];
    for (const name of categories()) {
      const commands = commandRows().filter((row) => categoryOf(row) === name);
      if (commands.length)
        result.push({ kind: "commands", key: `cmd:${name}`, label: categoryLabel(name), commands });
      if (withRecent && name === "Quick actions") {
        const recent = pipeline().results.slice(0, 6);
        if (recent.length)
          result.push({ kind: "notes", key: "notes", label: "Recently opened", items: recent });
      }
    }
    return result;
  };

  /**
   * Search results, ranked like T3 Code's palette: groups by their best match
   * class (commands first on ties), items by match class, then picks, then
   * quality × use.
   */
  const searchSections = (): Section[] => {
    const p = listParsed();
    const cmdTerms = commandTerms();
    const groups: { group: SearchGroup; items: SearchItem[] }[] = [];
    if (cmdTerms.length) {
      for (const name of categories()) {
        const rows = commandRows().filter((row) => categoryOf(row) === name);
        if (rows.length)
          groups.push({
            group: { kind: "commands", key: `cmd:${name}`, label: categoryLabel(name) },
            items: rows.map((row) => ({ type: "row", row })),
          });
      }
      if (!p.commandMode)
        groups.push({
          group: { kind: "commands", key: "suggestions", label: "Suggestions" },
          items: suggestionRows().map((row) => ({ type: "row", row })),
        });
    }
    // Note results follow the delayed query; until they catch up, show none.
    const pipe = pipeline();
    const noteTerms = pipe.parsed.textTerms;
    const keepNoteOrder =
      !noteTerms.length ||
      pipe.parsed.modifiers.sorts.length > 0 ||
      pipe.parsed.modifiers.groups.length > 0;
    // The query already ranks notes; only its best few can reach the list.
    const candidates = keepNoteOrder ? PALETTE_NOTE_LIMIT : NOTE_CANDIDATE_LIMIT;
    const scoreNote = noteScores();
    if (!p.commandMode && searchingNotes()) {
      if (pipe.groups.length > 0) {
        for (const g of flattenGroups(pipe.groups))
          groups.push({
            group: { kind: "notes", key: `group:${g.key}`, label: g.label, count: g.count },
            items: g.items.slice(0, candidates).map((result) => ({ type: "note", result })),
          });
      } else if (pipe.results.length) {
        groups.push({
          group: { kind: "notes", key: "notes", label: "Notes", count: pipe.totalUnique },
          items: pipe.results.slice(0, candidates).map((result) => ({ type: "note", result })),
        });
      }
    }

    const ranked = rankPaletteGroups(groups, (item, { typos }) =>
      item.type === "row"
        ? scoreRow(item.row, cmdTerms, typos)
        : scoreNote(item.result, noteTerms, typos),
    );
    const notesMatch = ranked.some(({ group }) => group.kind === "notes");
    return ranked.map(({ group, ranked: entries }): Section => {
      if (group.kind === "notes") {
        let items = entries.map(({ item }) => (item as { result: RankedNote }).result);
        // `sort:` and `group:` (and filter-only queries) keep the query's order.
        if (keepNoteOrder) {
          const order = new Map(pipe.results.map((result, index) => [result.note.id, index]));
          items = items.sort(
            (a, b) => (order.get(a.note.id) ?? 0) - (order.get(b.note.id) ?? 0),
          );
        }
        return { ...group, items: items.slice(0, PALETTE_NOTE_LIMIT) };
      }
      // Next to matching notes, and always for suggestions, only the best few.
      const limit =
        group.key === "suggestions" || notesMatch ? PALETTE_SECONDARY_LIMIT : Infinity;
      return {
        kind: "commands",
        key: group.key,
        label: group.label,
        commands: entries.slice(0, limit).map(({ item }) => (item as { row: Row }).row),
      };
    });
  };

  const sections = createMemo<Section[]>(() => {
    if (!services.ui.paletteOpen()) return [];
    const current = scope();
    if (current) {
      const commands = scopedRows();
      return commands.length
        ? [{ kind: "commands", key: `scope:${current.command.id}`, label: current.command.title, commands }]
        : [];
    }
    if (!listQuery().trim()) return browseSections(true);
    if (listParsed().commandMode && !commandTerms().length) return browseSections(false);
    return searchSections();
  });

  /** Every command row shown, to find the highlighted one. */
  const shownRows = createMemo(() =>
    sections().flatMap((section) => (section.kind === "commands" ? section.commands : [])),
  );
  const rowByValue = (value: string | null) =>
    shownRows().find((row) => value === `command ${row.key}`);

  const visibleNoteResults = createMemo<RankedNote[]>(() =>
    sections().flatMap((section) => (section.kind === "notes" ? section.items : [])),
  );

  /** Every row's value, in the order shown. */
  const shownValues = createMemo(() =>
    sections().flatMap((section) =>
      section.kind === "commands"
        ? section.commands.map((row) => `command ${row.key}`)
        : section.items.map((result) => noteRowValue(section.key, result.note.id)),
    ),
  );

  // The top row is highlighted, unless the arrow keys or the pointer moved the
  // highlight since the text last changed. This is controlled here because the
  // list picks its first row before the new results are on the page.
  createEffect(services.ui.paletteOpen, () => {
    setChosen(null);
  });
  const highlighted = createMemo(() => {
    const values = shownValues();
    const moved = chosen();
    if (moved && moved.query === query() && moved.value && values.includes(moved.value)) {
      return moved.value;
    }
    return values[0] ?? null;
  });

  /** Remember what was picked for this query, and count the use. */
  const remember = (key: string) => memory.record(query(), key);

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
      services.ui.message(`Saved query “${expression}”`);
    }
    editor.focusInput();
  }

  const selectedNote = createMemo(() => {
    const id = parseNoteRowId(highlighted());
    if (!id) return undefined;
    return visibleNoteResults().find((r) => r.note.id === id);
  });

  const canSelect = () => !!selectedNote() || !!rowByValue(highlighted());

  function enterScope(command: CommandSpec) {
    services.ui.setPaletteQuery(`${command.title}: `);
    editor.focusInput();
  }

  const tint = (row: Row) => {
    if (row.look?.property !== "tags") return undefined;
    return services.tags.tagOptionsByName().get(normalizeTag(row.look.option))?.color;
  };

  function CommandRow(props: { row: Row }) {
    // A choice row (scoped or a suggestion) runs; a command with choices opens them.
    const hasOptions = () => !props.row.choice && !!props.row.command.choices && !scope();
    const color = () => tint(props.row);
    const keys = () => (props.row.choice ? "" : services.commands.keyLabel(props.row.command.id));
    return (
      <CommandItem
        class={commandItem}
        aria-label={props.row.title}
        value={`command ${props.row.key}`}
        onSelect={() => {
          remember(props.row.key);
          if (hasOptions()) {
            enterScope(props.row.command);
            return;
          }
          services.ui.setPaletteOpen(false);
          services.commands
            .execute(props.row.command.id, props.row.choice?.args, { source: "palette" })
            .catch((error) => services.ui.message(readableError(error)));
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
      open={services.ui.paletteOpen()}
      onOpenChange={(open) => services.ui.setPaletteOpen(open)}
    >
      <DialogContent
        class="top-[16vh] max-h-[calc(100vh-16vh-24px)] w-[min(660px,calc(100vw-32px))] translate-y-0 gap-0 overflow-hidden rounded-xl bg-popover p-0 text-popover-fg backdrop-blur-[28px] backdrop-saturate-[1.7] [transition:opacity_140ms_var(--ease-out),scale_220ms_var(--ease-spring)] data-starting-style:scale-97 data-ending-style:scale-97"
        initialFocus="#nox-command-input"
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
          value={highlighted()}
          onValueChange={(value, details) => {
            if (details.reason === "list-navigation" || details.reason === "item-hover") {
              setChosen({ value, query: query() });
            }
          }}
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
                    id="nox-command-input"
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
                          services.ui.setPaletteOpen(false);
                          remember(`note:${hit.note.id}`);
                          services.spaces.open(
                            { type: "note", id: hit.note.id },
                            { focus: searching() ? hit.match?.ref : undefined, keep: true },
                          );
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
                        const row = rowByValue(value);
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
                              services.ui.setPaletteOpen(false);
                              remember(`note:${note.id}`);
                              services.spaces.open(
                                { type: "note", id: note.id },
                                { focus: searching() ? match?.ref : undefined },
                              );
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
                      <For each={group().commands} keyed={(row) => row.key}>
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
                    services.ui.setPaletteOpen(false);
                    remember(`note:${hit().note.id}`);
                    services.spaces.open(
                      { type: "note", id: hit().note.id },
                      { focus: searching() ? hit().match?.ref : undefined, keep: true },
                    );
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
