/** @jsxImportSource @solidjs/web */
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
  tagIcons,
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
    if (inputEl) setCaret(inputEl.selectionStart);
  };

  function commitCompletion(
    items: QueryCompletion[],
    index: number,
    replaceRange: { start: number; end: number },
  ) {
    const chosen = items[index]!;
    const raw = options.query();
    const next =
      raw.slice(0, replaceRange.start) +
      chosen.insertText +
      raw.slice(replaceRange.end);
    const nextCaret = replaceRange.start + chosen.insertText.length;

    // Keep the completion list active for repeated Tab cycling (1st → 2nd → 3rd → …)
    // until the user presses Space or types any edit.
    setCycle({
      items,
      index,
      range: { start: replaceRange.start, end: nextCaret },
      expectedQuery: next,
    });

    options.setQuery(next);
    setCaret(nextCaret);
    queueMicrotask(() => {
      if (inputEl) {
        inputEl.focus();
        inputEl.setSelectionRange(nextCaret, nextCaret);
      }
      syncHighlights();
    });
  }

  function applyCompletion(completion: QueryCompletion) {
    const cycling = activeCycle();
    if (cycling) {
      const idx = cycling.items.findIndex((item) => item.label === completion.label);
      commitCompletion(cycling.items, idx >= 0 ? idx : 0, cycling.range);
      return;
    }
    const items = displayedCompletions();
    const idx = items.findIndex((item) => item.label === completion.label);
    const list = idx >= 0 ? items : [completion];
    commitCompletion(list, idx >= 0 ? idx : 0, completion.replaceRange);
  }

  function cycleCompletion(step: 1 | -1 = 1): boolean {
    const cycling = activeCycle();
    if (cycling) {
      if (!cycling.items.length) return false;
      const nextIndex =
        (cycling.index + step + cycling.items.length) % cycling.items.length;
      commitCompletion(cycling.items, nextIndex, cycling.range);
      return true;
    }
    const items = completions();
    if (!items.length) return false;
    const index = step > 0 ? 0 : items.length - 1;
    commitCompletion(items, index, items[index]!.replaceRange);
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

const pillMark =
  "rounded-full py-[1px] bg-[color-mix(in_oklch,var(--q-pill-color)_18%,transparent)] shadow-[0_0_0_1.5px_color-mix(in_oklch,var(--q-pill-color)_18%,transparent),0_0_0_2.5px_color-mix(in_oklch,var(--q-pill-color)_45%,transparent)]";

/**
 * Character-aligned syntax highlight overlay shared by the Sidebar search box
 * and Cmd+K palette.
 *
 * Renders the visible colored text and rounded pill highlights while the
 * foreground `<input>` uses `text-transparent caret-popover-fg` so font colors
 * match the completion chips below with pixel-exact caret alignment.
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
          const { token, text, tagColor, tagIcon } = s;

          if (token.kind === "tag" && tagColor) {
            return (
              <mark
                class={cn("relative text-popover-fg", pillMark)}
                style={{ "--q-pill-color": tagColor }}
              >
                {text}
                <Show when={tagIcon}>
                  {(name) => (
                    <span class="sr-only">
                      <Icon icon={tagIcons[name() as TagIcon]} size={10} />
                    </span>
                  )}
                </Show>
              </mark>
            );
          }

          if (token.kind === "text") {
            return <>{text}</>;
          }

          if (token.kind === "modifier") {
            return (
              <mark
                class={cn(pillMark, "text-orange-300")}
                style={{ "--q-pill-color": "var(--color-orange-500, #f97316)" }}
              >
                {text}
              </mark>
            );
          }

          if (token.kind === "property-name" || token.kind === "operator") {
            return (
              <mark
                class={cn(pillMark, "text-blue-300")}
                style={{ "--q-pill-color": "var(--color-blue-500, #3b82f6)" }}
              >
                {text}
              </mark>
            );
          }

          if (token.kind === "property-value") {
            return (
              <mark
                class={cn(pillMark, "text-emerald-300")}
                style={{ "--q-pill-color": "var(--color-emerald-500, #10b981)" }}
              >
                {text}
              </mark>
            );
          }

          if (token.kind === "boolean" || token.kind === "property-op" || token.kind === "command-prefix") {
            return (
              <mark class="rounded-full bg-surface-fg/10 text-surface-muted shadow-[0_0_0_1px_color-mix(in_oklch,var(--color-surface-fg)_10%,transparent)]">
                {text}
              </mark>
            );
          }

          // Error / incomplete token: red underline
          return (
            <mark class="rounded-full bg-red-500/18 text-red-300 underline decoration-red-500 decoration-wavy underline-offset-2">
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
                  "inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  item.kind === "modifier"
                    ? "bg-orange-500/15 text-orange-300 hover:bg-orange-500/25"
                    : item.kind === "tag"
                      ? "bg-[color-mix(in_oklch,var(--q-chip-color)_20%,transparent)] text-popover-fg outline outline-1 outline-[color-mix(in_oklch,var(--q-chip-color)_45%,transparent)] hover:bg-[color-mix(in_oklch,var(--q-chip-color)_30%,transparent)]"
                      : "bg-blue-500/15 text-blue-300 hover:bg-blue-500/25",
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
