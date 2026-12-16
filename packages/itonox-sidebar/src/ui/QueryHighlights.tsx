/** @jsxImportSource @solidjs/web */
import { X } from "lucide";
import { For, Show, createEffect, createMemo, createSignal, type Accessor } from "solid-js";
import type { PropertyCatalog } from "@itonox/core/properties";
import { normalizeTag } from "@itonox/query/atoms";
import { tagSearchName } from "@itonox/query/tags";
import {
  queryCompletions,
  type ClassifiedToken,
  type ParsedUnifiedQuery,
  type QueryCompletion,
  type QueryDiagnostic,
} from "@itonox/query/unifiedQuery";
import {
  defaultTagColor,
  tagColorValue,
  type TagColor,
  type TagIcon,
} from "@itonox/property-types/look";
import { Icon } from "@itonox/ui/Icon";
import { cn } from "@itonox/ui/cn";

export type TagLookInfo = {
  name: string;
  color: TagColor;
  icon?: TagIcon;
};

export type QueryPillKind = "tag" | "modifier" | "property";

export type QueryPill = {
  id: string;
  kind: QueryPillKind;
  text: string;
  tagName?: string;
  label: string;
  detail?: string;
  range: { start: number; end: number };
};

export type QueryPillSplit = {
  pills: QueryPill[];
  prefixEnd: number;
  rest: string;
};

/**
 * Extract leading committed structured tokens (followed by whitespace) into
 * real pill chips while leaving the active token / free text in `rest`.
 * Falls back to plain text editing (`pills: []`) for command mode, Boolean
 * expressions (`&&`, `||`, `!`, `(`), or invalid queries.
 */
export function extractQueryPills(
  raw: string,
  parsed: ParsedUnifiedQuery,
): QueryPillSplit {
  if (
    !raw ||
    parsed.commandMode ||
    parsed.tokens.some((t) => t.kind === "boolean" || t.kind === "error")
  ) {
    return { pills: [], prefixEnd: 0, rest: raw };
  }

  const tokens = parsed.tokens;
  const pills: QueryPill[] = [];
  let prefixEnd = 0;
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (!tok.valid) break;

    let candidate: Omit<QueryPill, "id"> | null = null;
    let nextIndex = i + 1;

    if (tok.kind === "tag" && tok.tagName) {
      candidate = {
        kind: "tag",
        text: raw.slice(tok.range.start, tok.range.end),
        tagName: tok.tagName,
        label: tok.label,
        detail: tok.detail,
        range: tok.range,
      };
    } else if (tok.kind === "modifier") {
      candidate = {
        kind: "modifier",
        text: raw.slice(tok.range.start, tok.range.end),
        label: tok.label,
        detail: tok.detail,
        range: tok.range,
      };
    } else if (tok.kind === "operator") {
      candidate = {
        kind: "property",
        text: raw.slice(tok.range.start, tok.range.end),
        label: tok.label,
        detail: tok.detail,
        range: tok.range,
      };
    } else if (tok.kind === "property-name") {
      const op = tokens[i + 1];
      const val = tokens[i + 2];
      if (op?.kind === "property-op") {
        if (
          val &&
          val.valid &&
          (val.kind === "property-value" || val.kind === "property-name") &&
          (op.raw !== ":" ||
            (op.range.start === tok.range.end && val.range.start === op.range.end))
        ) {
          const range = { start: tok.range.start, end: val.range.end };
          candidate = {
            kind: "property",
            text: raw.slice(range.start, range.end),
            label: tok.label,
            detail: val.detail ?? tok.detail,
            range,
          };
          nextIndex = i + 3;
        } else {
          // Incomplete property filter like `has:` or `modified:` — keep editable.
          break;
        }
      } else {
        candidate = {
          kind: "property",
          text: raw.slice(tok.range.start, tok.range.end),
          label: tok.label,
          detail: tok.detail,
          range: tok.range,
        };
      }
    } else {
      break;
    }

    if (!candidate) break;
    // Only commit into a pill once followed by whitespace.
    const end = candidate.range.end;
    if (end >= raw.length || !/\s/.test(raw[end]!)) break;

    pills.push({
      ...candidate,
      id: `${candidate.range.start}:${candidate.range.end}:${candidate.text}`,
    });

    let nextStart = end;
    while (nextStart < raw.length && /\s/.test(raw[nextStart]!)) nextStart++;
    prefixEnd = nextStart;
    i = nextIndex;
  }

  return {
    pills,
    prefixEnd,
    rest: raw.slice(prefixEnd),
  };
}

/** Shared pill styling used by both inline query pills and completion chips. */
function queryChipClass(kind: QueryPillKind, interactive = true): string {
  return cn(
    "inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
    kind === "modifier"
      ? cn(
          "bg-orange-500/15 text-orange-300 outline outline-1 outline-orange-500/35",
          interactive && "hover:bg-orange-500/25",
        )
      : kind === "tag"
        ? cn(
            "bg-[color-mix(in_oklch,var(--q-chip-color)_20%,transparent)] text-popover-fg outline outline-1 outline-[color-mix(in_oklch,var(--q-chip-color)_45%,transparent)]",
            interactive &&
              "hover:bg-[color-mix(in_oklch,var(--q-chip-color)_30%,transparent)]",
          )
        : cn(
            "bg-blue-500/15 text-blue-300 outline outline-1 outline-blue-500/35",
            interactive && "hover:bg-blue-500/25",
          ),
  );
}

type HighlightSlice =
  | { plain: true; text: string }
  | {
      plain: false;
      text: string;
      token: ClassifiedToken;
      tagColor?: string;
      tagIcon?: TagIcon;
    };

/**
 * Build contiguous text + classified token slices from a raw query string
 * and its parser token ranges so the highlight overlay aligns character-for-character
 * with the underlying `<input>`.
 */
export function buildHighlightSlices(
  raw: string,
  tokens: readonly ClassifiedToken[],
  tagsByName: ReadonlyMap<string, TagLookInfo>,
): HighlightSlice[] {
  const out: HighlightSlice[] = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.range.start < cursor) continue;
    if (token.range.start > cursor) {
      out.push({ plain: true, text: raw.slice(cursor, token.range.start) });
    }
    const text = raw.slice(token.range.start, token.range.end);
    if (token.kind === "tag" && token.tagName) {
      const info = tagsByName.get(token.tagName);
      out.push({
        plain: false,
        text,
        token,
        tagColor: tagColorValue(info?.color ?? defaultTagColor(token.tagName)),
        tagIcon: info?.icon,
      });
    } else {
      out.push({ plain: false, text, token });
    }
    cursor = token.range.end;
  }
  if (cursor < raw.length) {
    out.push({ plain: true, text: raw.slice(cursor) });
  }
  return out;
}

/** Find the token containing or immediately preceding the caret offset. */
export function tokenAtOffset(
  tokens: readonly ClassifiedToken[],
  offset: number | null,
): ClassifiedToken | undefined {
  if (offset === null) return undefined;
  return tokens.find(
    (t) => offset >= t.range.start && offset <= t.range.end,
  );
}

type CompletionCycle = {
  items: QueryCompletion[];
  index: number;
  range: { start: number; end: number };
  expectedQuery: string;
};

/**
 * Shared query-input editor controller for both the Sidebar `SearchBox` and
 * `CommandPalette`: tag lookup map, caret tracking, highlight scroll sync,
 * active token lookup, Tab-cycling completions, and diagnostic fix application.
 */
export function createQueryInputState(options: {
  query: Accessor<string>;
  setQuery: (next: string) => void;
  parsed: Accessor<ParsedUnifiedQuery>;
  catalog: PropertyCatalog;
  tagOptions: Accessor<readonly { name: string; color: string; icon?: string }[]>;
  enabled?: Accessor<boolean>;
}) {
  const [caret, setCaret] = createSignal<number | null>(null);
  const [cycle, setCycle] = createSignal<CompletionCycle | null>(null);
  let inputEl: HTMLInputElement | undefined;
  let highlightsEl: HTMLDivElement | undefined;

  const isEnabled = () => (options.enabled ? options.enabled() : true);

  const activeCycle = () => {
    const current = cycle();
    if (!current || !isEnabled()) return null;
    return current.expectedQuery === options.query() ? current : null;
  };

  const tagsByName = createMemo<Map<string, TagLookInfo>>(() => {
    if (!isEnabled()) return new Map();
    const map = new Map<string, TagLookInfo>();
    for (const tag of options.tagOptions()) {
      const info: TagLookInfo = {
        name: tag.name,
        color: tag.color as TagColor,
        icon: tag.icon as TagIcon | undefined,
      };
      map.set(normalizeTag(tag.name), info);
      map.set(tagSearchName(tag.name), info);
    }
    return map;
  });

  const pillSplit = createMemo<QueryPillSplit>(() => {
    const raw = options.query();
    if (!isEnabled()) return { pills: [], prefixEnd: 0, rest: raw };
    return extractQueryPills(raw, options.parsed());
  });

  const pills = () => pillSplit().pills;
  const inputText = () => pillSplit().rest;

  const inputTokens = createMemo<ClassifiedToken[]>(() => {
    const offset = pillSplit().prefixEnd;
    if (offset === 0) return options.parsed().tokens;
    const out: ClassifiedToken[] = [];
    for (const token of options.parsed().tokens) {
      if (token.range.end <= offset) continue;
      out.push({
        ...token,
        range: {
          start: Math.max(0, token.range.start - offset),
          end: Math.max(0, token.range.end - offset),
        },
      });
    }
    return out;
  });

  const setInputText = (nextRest: string) => {
    const raw = options.query();
    const prefix = raw.slice(0, pillSplit().prefixEnd);
    options.setQuery(prefix + nextRest);
  };

  const removePill = (pill: QueryPill) => {
    setCycle(null);
    const raw = options.query();
    let end = pill.range.end;
    while (end < raw.length && /\s/.test(raw[end]!)) end++;
    const next = raw.slice(0, pill.range.start) + raw.slice(end);
    options.setQuery(next);
    queueMicrotask(() => {
      if (inputEl) {
        inputEl.focus();
        const len = inputEl.value.length;
        inputEl.setSelectionRange(len, len);
      }
      syncHighlights();
    });
  };

  /**
   * Called on Backspace: when the caret is at offset 0 of `<input>` and there
   * are committed pills before it, pops the last pill back into editable text
   * (when `<input>` is empty) or removes it (when `<input>` already has text).
   */
  const popLastPill = (): boolean => {
    if (!inputEl) return false;
    if (inputEl.selectionStart !== 0 || inputEl.selectionEnd !== 0) return false;
    const currentPills = pills();
    if (!currentPills.length) return false;
    const last = currentPills[currentPills.length - 1]!;
    setCycle(null);
    const raw = options.query();
    if (!inputText()) {
      // Remove the trailing whitespace after the last pill so it seamlessly
      // re-enters `<input>` as editable text.
      const next = raw.slice(0, last.range.end);
      options.setQuery(next);
      queueMicrotask(() => {
        if (inputEl) {
          inputEl.focus();
          const len = inputEl.value.length;
          inputEl.setSelectionRange(len, len);
        }
        syncHighlights();
      });
      return true;
    }
    removePill(last);
    return true;
  };

  const activeToken = createMemo(() =>
    tokenAtOffset(options.parsed().tokens, caret()),
  );

  const completions = createMemo<QueryCompletion[]>(() => {
    if (!isEnabled()) return [];
    const cycling = activeCycle();
    if (cycling) return cycling.items;
    const raw = options.query();
    const pos = caret() ?? raw.length;
    return queryCompletions(
      raw,
      pos,
      options.catalog,
      options.tagOptions().map((t) => t.name),
    ).filter(
      (c) =>
        c.insertText.toLowerCase() !==
        raw.slice(c.replaceRange.start, c.replaceRange.end).toLowerCase(),
    );
  });

  const fallbackCompletions = createMemo<QueryCompletion[]>(() => {
    if (!isEnabled() || completions().length > 0) return [];
    const raw = options.query();
    const pos = caret() ?? raw.length;
    const needsSpace = pos > 0 && !/\s/.test(raw[pos - 1]!);
    const pad = needsSpace ? " " : "";
    const replaceRange = { start: pos, end: pos };
    const out: QueryCompletion[] = [];

    for (const tag of options.tagOptions().slice(0, 2)) {
      const escaped = /[\s&|!()"'=<>:]/.test(tag.name)
        ? JSON.stringify(tag.name)
        : tag.name;
      out.push({
        label: `#${tag.name}`,
        insertText: `${pad}#${escaped}`,
        kind: "tag",
        detail: "Tag filter",
        replaceRange,
      });
    }

    out.push(
      {
        label: "has:",
        insertText: `${pad}has:`,
        kind: "property",
        detail: "Property",
        replaceRange,
      },
      {
        label: "modified:today",
        insertText: `${pad}modified:today`,
        kind: "property",
        detail: "Recent",
        replaceRange,
      },
      {
        label: "sort:modified",
        insertText: `${pad}sort:modified`,
        kind: "modifier",
        detail: "Sort",
        replaceRange,
      },
      {
        label: "group:tag",
        insertText: `${pad}group:tag`,
        kind: "modifier",
        detail: "Group",
        replaceRange,
      },
      {
        label: "limit:10",
        insertText: `${pad}limit:10`,
        kind: "modifier",
        detail: "Limit",
        replaceRange,
      },
    );

    return out;
  });

  const displayedCompletions = () =>
    completions().length > 0 ? completions() : fallbackCompletions();

  const activeCompletionIndex = () => activeCycle()?.index ?? -1;

  const syncHighlights = () => {
    if (highlightsEl && inputEl) highlightsEl.scrollLeft = inputEl.scrollLeft;
    if (inputEl) {
      const localCaret = inputEl.selectionStart;
      setCaret(localCaret === null ? null : pillSplit().prefixEnd + localCaret);
    }
  };

  function commitCompletion(
    items: QueryCompletion[],
    index: number,
    replaceRange: { start: number; end: number },
    keepCycling = true,
  ) {
    const chosen = items[index]!;
    const raw = options.query();
    const needsTrailingSpace =
      !keepCycling &&
      !chosen.insertText.endsWith(":") &&
      (replaceRange.end >= raw.length || !/\s/.test(raw[replaceRange.end]!));
    const inserted = needsTrailingSpace ? `${chosen.insertText} ` : chosen.insertText;
    const next =
      raw.slice(0, replaceRange.start) + inserted + raw.slice(replaceRange.end);
    const nextCaret = replaceRange.start + inserted.length;

    // Keep the completion list active for repeated Tab cycling (1st → 2nd → 3rd → …)
    // until the user presses Space or types any edit.
    if (keepCycling) {
      setCycle({
        items,
        index,
        range: { start: replaceRange.start, end: nextCaret },
        expectedQuery: next,
      });
    } else {
      setCycle(null);
    }

    options.setQuery(next);
    setCaret(nextCaret);
    queueMicrotask(() => {
      if (inputEl) {
        inputEl.focus();
        const localCaret = Math.max(
          0,
          Math.min(inputEl.value.length, nextCaret - pillSplit().prefixEnd),
        );
        inputEl.setSelectionRange(localCaret, localCaret);
      }
      syncHighlights();
    });
  }

  function applyCompletion(completion: QueryCompletion) {
    const cycling = activeCycle();
    if (cycling) {
      const idx = cycling.items.findIndex((item) => item.label === completion.label);
      commitCompletion(cycling.items, idx >= 0 ? idx : 0, cycling.range, false);
      return;
    }
    const items = displayedCompletions();
    const idx = items.findIndex((item) => item.label === completion.label);
    const list = idx >= 0 ? items : [completion];
    commitCompletion(list, idx >= 0 ? idx : 0, completion.replaceRange, false);
  }

  function cycleCompletion(step: 1 | -1 = 1): boolean {
    const cycling = activeCycle();
    if (cycling) {
      if (!cycling.items.length) return false;
      const nextIndex =
        (cycling.index + step + cycling.items.length) % cycling.items.length;
      commitCompletion(cycling.items, nextIndex, cycling.range, true);
      return true;
    }
    const items = completions();
    if (!items.length) return false;
    const index = step > 0 ? 0 : items.length - 1;
    commitCompletion(items, index, items[index]!.replaceRange, true);
    return true;
  }

  /**
   * Called on Space: clears the active completion cycle. When the chosen
   * completion ends with `:` (e.g. `has:`, `read-only:`), returns `true` so
   * the caller prevents inserting a space and immediately shows the next-level
   * completions after `:`.
   */
  function consumeSpace(): boolean {
    const cycling = activeCycle();
    if (!cycling) return false;
    const chosen = cycling.items[cycling.index];
    setCycle(null);
    return !!chosen?.insertText.endsWith(":");
  }

  function applyFix(range: { start: number; end: number }, replacement: string) {
    setCycle(null);
    const raw = options.query();
    options.setQuery(raw.slice(0, range.start) + replacement + raw.slice(range.end));
    inputEl?.focus();
  }

  return {
    caret,
    setCaret,
    pills,
    inputText,
    inputTokens,
    setInputText,
    removePill,
    popLastPill,
    tagsByName,
    activeToken,
    completions,
    displayedCompletions,
    activeCompletionIndex,
    syncHighlights,
    applyCompletion,
    cycleCompletion,
    consumeSpace,
    applyFix,
    setInputRef: (el: HTMLInputElement) => {
      inputEl = el;
    },
    setHighlightsRef: (el: HTMLDivElement) => {
      highlightsEl = el;
    },
    focusInput: () => inputEl?.focus(),
  };
}

/**
 * Inline pill chips for committed structured query tokens (`#tag`, `group:`,
 * `sort:`, `has:`, `prop:value`, etc.), styled identically to `QueryCompletionChips`.
 */
export function QueryTokenPills(props: {
  pills: readonly QueryPill[];
  tagsByName: ReadonlyMap<string, TagLookInfo>;
  onRemove: (pill: QueryPill) => void;
}) {
  return (
    <For each={props.pills}>
      {(pill) => {
        const tagColor = () => {
          if (pill.kind !== "tag" || !pill.tagName) return undefined;
          const info = props.tagsByName.get(pill.tagName);
          return tagColorValue(info?.color ?? defaultTagColor(pill.tagName));
        };
        return (
          <span
            class={cn(queryChipClass(pill.kind, false), "pr-1.5")}
            style={tagColor() ? { "--q-chip-color": tagColor() } : undefined}
            title={pill.detail ? `${pill.label} · ${pill.detail}` : pill.label}
          >
            <span>{pill.text}</span>
            <button
              type="button"
              class="inline-flex size-3.5 items-center justify-center rounded-full opacity-60 transition-opacity hover:opacity-100"
              aria-label={`Remove ${pill.text}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation();
                props.onRemove(pill);
              }}
            >
              <Icon icon={X} size={10} />
            </button>
          </span>
        );
      }}
    </For>
  );
}

/**
 * Character-aligned syntax highlight overlay for the active `<input>` text.
 * Uses clean text coloring without cramped inline borders (committed tokens
 * render as full pill chips via `QueryTokenPills`).
 */
export function QueryHighlightOverlay(props: {
  ref?: (el: HTMLDivElement) => void;
  raw: string;
  tokens: readonly ClassifiedToken[];
  tagsByName: ReadonlyMap<string, TagLookInfo>;
  class?: string;
}) {
  const slices = createMemo(() =>
    buildHighlightSlices(props.raw, props.tokens, props.tagsByName),
  );

  return (
    <div
      ref={props.ref}
      class={cn(
        "pointer-events-none absolute inset-0 overflow-hidden whitespace-pre text-popover-fg forced-colors:invisible",
        props.class,
      )}
      aria-hidden="true"
    >
      <For each={slices()}>
        {(s) => {
          if (s.plain) return <>{s.text}</>;
          const { token, text, tagColor } = s;

          if (token.kind === "tag" && tagColor) {
            return (
              <mark
                class="bg-transparent"
                style={{ color: `color-mix(in oklch, ${tagColor} 78%, white)` }}
              >
                {text}
              </mark>
            );
          }

          if (token.kind === "text") {
            return <>{text}</>;
          }

          if (token.kind === "modifier") {
            return <mark class="bg-transparent text-orange-300">{text}</mark>;
          }

          if (token.kind === "property-name" || token.kind === "operator") {
            return <mark class="bg-transparent text-blue-300">{text}</mark>;
          }

          if (token.kind === "property-value") {
            return <mark class="bg-transparent text-emerald-300">{text}</mark>;
          }

          if (
            token.kind === "boolean" ||
            token.kind === "property-op" ||
            token.kind === "command-prefix"
          ) {
            return <mark class="bg-transparent text-surface-muted">{text}</mark>;
          }

          // Error / incomplete token: red underline
          return (
            <mark class="bg-transparent text-red-300 underline decoration-red-500 decoration-wavy underline-offset-2">
              {text}
            </mark>
          );
        }}
      </For>
    </div>
  );
}

/**
 * Single-row horizontal scrollable autocomplete chips shared by Sidebar and Cmd+K.
 * Automatically scrolls the active Tab-selected chip into view.
 */
export function QueryCompletionChips(props: {
  completions: readonly QueryCompletion[];
  activeIndex?: number;
  tagsByName?: ReadonlyMap<string, TagLookInfo>;
  onSelect: (completion: QueryCompletion) => void;
}) {
  let listEl: HTMLDivElement | undefined;
  createEffect(
    () => props.activeIndex,
    (idx) => {
      if (idx === undefined || idx < 0 || !listEl) return;
      const child = listEl.children[idx] as HTMLElement | undefined;
      child?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
  );
  return (
    <Show when={props.completions.length > 0}>
      <div
        ref={(el) => (listEl = el)}
        class="-mx-0.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="listbox"
        aria-label="Query suggestions"
      >
        <For each={props.completions}>
          {(item, index) => {
            const selected = () => props.activeIndex === index();
            const pillKind = (): QueryPillKind =>
              item.kind === "modifier"
                ? "modifier"
                : item.kind === "tag"
                  ? "tag"
                  : "property";
            const tagColor = () => {
              if (item.kind !== "tag") return undefined;
              const name = normalizeTag(item.label.replace(/^#/, ""));
              const info = props.tagsByName?.get(name);
              return tagColorValue(info?.color ?? defaultTagColor(name));
            };
            return (
              <button
                type="button"
                role="option"
                aria-selected={selected() ? "true" : "false"}
                class={cn(
                  queryChipClass(pillKind(), true),
                  selected() && "ring-2 ring-accent ring-offset-1 ring-offset-popover",
                )}
                style={tagColor() ? { "--q-chip-color": tagColor() } : undefined}
                title={item.detail ?? item.label}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => props.onSelect(item)}
              >
                <span>{item.label}</span>
                <Show when={item.detail && item.detail !== item.label && item.kind !== "tag"}>
                  <span class="opacity-65">{item.detail}</span>
                </Show>
              </button>
            );
          }}
        </For>
      </div>
    </Show>
  );
}
export function QueryFeedbackBar(props: {
  activeToken?: ClassifiedToken;
  diagnostics: readonly QueryDiagnostic[];
  onApplyFix?: (range: { start: number; end: number }, replacement: string) => void;
}) {
  const firstError = () =>
    props.diagnostics.find((d) => d.severity === "error") ?? props.diagnostics[0];

  return (
    <Show when={firstError() || props.activeToken}>
      <div class="flex flex-wrap items-center gap-1.5 text-[11px] leading-snug">
        <Show
          when={firstError()}
          fallback={
            <Show when={props.activeToken}>
              {(tok) => (
                <span class="inline-flex items-center gap-1.5 text-surface-muted" role="status">
                  <span class="font-medium text-popover-fg">{tok().label}</span>
                  <Show when={tok().detail}>
                    <span>· {tok().detail}</span>
                  </Show>
                </span>
              )}
            </Show>
          }
        >
          {(diag) => (
            <span class="inline-flex flex-wrap items-center gap-1.5 text-red-400" role="alert">
              <span>{diag().message}</span>
              <Show when={props.onApplyFix ? diag().suggestion : undefined}>
                {(sug) => (
                  <button
                    type="button"
                    class="rounded bg-red-500/15 px-1.5 py-0.5 text-[11px] font-medium text-red-300 hover:bg-red-500/25"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      props.onApplyFix?.(sug().range, sug().replacement)
                    }
                  >
                    Use {sug().label}
                  </button>
                )}
              </Show>
            </span>
          )}
        </Show>
      </div>
    </Show>
  );
}
