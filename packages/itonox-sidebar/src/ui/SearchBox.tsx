/** @jsxImportSource @solidjs/web */
import { Bookmark, Plus, Search } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { titleWithKey } from "@itonox/core/commands";
import { parseTabKey } from "@itonox/core/spaces";
import { normalizeTag } from "@itonox/query/tagQuery";
import { tagSearchName } from "@itonox/query/tags";
import { queryCompletions, type QueryCompletion } from "@itonox/query/unifiedQuery";
import {
  tagColorClass,
  tagForeground,
  tagIcons,
  type TagColor,
  type TagIcon,
} from "@itonox/property-types/look";
import { Icon } from "@itonox/ui/Icon";
import { Kbd } from "@itonox/ui/Kbd";
import { useSidebar } from "../state";
import { QueryFolder } from "./QueryFolders";
import {
  QueryCompletionChips,
  QueryFeedbackBar,
  QueryHighlightOverlay,
  tokenAtOffset,
  type TagLookInfo,
} from "./QueryHighlights";

/**
 * Zen's URL bar, as the unified query search: type text, `#tags`, properties,
 * `group:` / `sort:` / `limit:` modifiers, pick suggestions, preview live
 * results, and save as a Query in the current space.
 */
export function SearchBox() {
  const app = useApp();
  const state = useSidebar();
  const [caret, setCaret] = createSignal<number | null>(null);
  let inputEl!: HTMLInputElement;
  let highlightsEl!: HTMLDivElement;

  const parsed = () => state.unifiedParsed();
  const hasError = () => !state.exactCustom() && !parsed().valid;
  const activeToken = createMemo(() => tokenAtOffset(parsed().tokens, caret()));

  const tagsByName = createMemo<Map<string, TagLookInfo>>(() => {
    const map = new Map<string, TagLookInfo>();
    for (const tag of app.tagOptions()) {
      const info: TagLookInfo = {
        name: tag.name,
        color: tag.color as TagColor,
        icon: tag.icon as TagIcon,
      };
      map.set(normalizeTag(tag.name), info);
      map.set(tagSearchName(tag.name), info);
    }
    return map;
  });

  const syncHighlights = () => {
    if (highlightsEl && inputEl) highlightsEl.scrollLeft = inputEl.scrollLeft;
    if (inputEl) setCaret(inputEl.selectionStart);
  };

  function applyFix(range: { start: number; end: number }, replacement: string) {
    const raw = state.query();
    state.updateQuery(raw.slice(0, range.start) + replacement + raw.slice(range.end));
  }

  const completions = createMemo<QueryCompletion[]>(() => {
    if (!state.draft() || state.exactCustom()) return [];
    const raw = state.query();
    const pos = caret() ?? raw.length;
    return queryCompletions(
      raw,
      pos,
      app.properties,
      app.tagOptions().map((t) => t.name),
    ).filter(
      (c) =>
        c.insertText.toLowerCase() !==
        raw.slice(c.replaceRange.start, c.replaceRange.end).toLowerCase(),
    );
  });

  function applyCompletion(completion: QueryCompletion) {
    const raw = state.query();
    const next =
      raw.slice(0, completion.replaceRange.start) +
      completion.insertText +
      raw.slice(completion.replaceRange.end);
    state.updateQuery(next);
    const nextCaret = completion.replaceRange.start + completion.insertText.length;
    setCaret(nextCaret);
    queueMicrotask(() => {
      if (inputEl) {
        inputEl.focus();
        inputEl.setSelectionRange(nextCaret, nextCaret);
      }
      syncHighlights();
    });
  }

  const currentSort = () => parsed().modifiers.sorts[0]?.field ?? "";
  const currentGroup = () => parsed().modifiers.groups[0]?.field ?? "";

  const groupableProperties = createMemo(() =>
    app.properties
      .all()
      .map((entry) => entry.property)
      .filter((prop) => prop.id !== "tags"),
  );

  return (
    <section class="search" aria-label="Queries">
      <div class="search-field" data-invalid={hasError() ? "" : undefined}>
        <Icon icon={Search} size={14} class="search-icon" />
        <div class="relative min-w-0 flex-1 basis-0">
          <QueryHighlightOverlay
            ref={(el) => (highlightsEl = el)}
            raw={state.query()}
            tokens={parsed().tokens}
            tagsByName={tagsByName()}
            class="search-input"
          />
          <input
            ref={(el) => {
              inputEl = el;
              state.setSearchInput(el);
            }}
            class="search-input relative w-full bg-transparent"
            type="search"
            id="note-tag-query"
            placeholder="Search notes, #tags, properties…"
            aria-label="Search"
            aria-describedby={hasError() ? "note-query-error" : undefined}
            aria-invalid={hasError() ? "true" : "false"}
            autocomplete="off"
            spellcheck={false}
            value={state.query()}
            onInput={(event) => {
              const value = event.currentTarget.value;
              state.setQuery(value);
              state.setDraftOpen(true);
              queueMicrotask(syncHighlights);
              if (
                app.savedQueries().some(({ expression }) => expression === value.trim())
              )
                state.expandQuery(value.trim(), true);
            }}
            onClick={syncHighlights}
            onKeyUp={syncHighlights}
            onScroll={syncHighlights}
            onKeyDown={(event) => {
              if (event.key === "Tab" && !event.shiftKey) {
                const first = completions()[0];
                if (first) {
                  event.preventDefault();
                  applyCompletion(first);
                  return;
                }
              }
              if (event.key === "Escape" && state.query()) {
                event.stopPropagation();
                state.setQuery("");
              }
              if (event.key === "Enter") {
                const match = state.exactCustom();
                if (match) state.openCustom(match.folder);
                else if (state.canSave()) state.saveQuery();
              }
            }}
          />
        </div>
        <Show when={state.canSave()}>
          <button
            type="button"
            class="search-save"
            aria-label="Save query"
            title="Save query in this space"
            onClick={() => {
              state.saveQuery();
              state.focusSearch();
            }}
          >
            Save
          </button>
        </Show>
        <button
          type="button"
          class="search-palette"
          aria-label="Open command palette"
          aria-keyshortcuts="Meta+K Control+K"
          title={titleWithKey("Command palette", app.commands.keyLabel("workbench.palette"))}
          onClick={() => app.setPaletteOpen(true)}
        >
          <Kbd>{app.commands.keyLabel("workbench.palette")}</Kbd>
        </button>
      </div>

      <div id="note-query-error">
        <QueryFeedbackBar
          activeToken={state.draft() ? activeToken() : undefined}
          diagnostics={state.exactCustom() ? [] : parsed().diagnostics}
          onApplyFix={applyFix}
        />
        <QueryCompletionChips
          completions={completions()}
          onSelect={applyCompletion}
        />
      </div>

      <Show when={state.draft() && !state.exactCustom()}>
        <div class="flex flex-wrap items-center gap-1.5 px-1 pt-1 text-[11px] text-surface-muted">
          <label class="inline-flex items-center gap-1">
            <span>Group:</span>
            <select
              aria-label="Group by"
              class="rounded bg-surface-fg/8 px-1.5 py-0.5 text-[11px] text-popover-fg outline-none"
              value={currentGroup()}
              onChange={(event) => {
                const field = event.currentTarget.value;
                state.setDraftGroup(field ? { field } : null);
              }}
            >
              <option value="">None</option>
              <option value="tag">Tag</option>
              <option value="kind">Kind</option>
              <For each={groupableProperties()}>
                {(prop) => <option value={prop.key}>{prop.name}</option>}
              </For>
            </select>
          </label>
          <label class="inline-flex items-center gap-1">
            <span>Sort:</span>
            <select
              aria-label="Sort by"
              class="rounded bg-surface-fg/8 px-1.5 py-0.5 text-[11px] text-popover-fg outline-none"
              value={currentSort()}
              onChange={(event) => {
                const field = event.currentTarget.value;
                state.setDraftSort(field ? { field } : null);
              }}
            >
              <option value="">Default</option>
              <option value="modified">Modified</option>
              <option value="created">Created</option>
              <option value="opened">Opened</option>
              <option value="title">Title</option>
              <For each={groupableProperties()}>
                {(prop) => <option value={prop.key}>{prop.name}</option>}
              </For>
            </select>
          </label>
          <Show when={state.semanticPending()}>
            <span class="ml-auto text-[10.5px] text-purple-400">Semantic…</span>
          </Show>
        </div>
      </Show>

      <Show
        when={
          state.customMatches().length ||
          (state.draft() && (state.partial() || state.expectsOperand()))
        }
      >
        <div class="chips" aria-label="Queries and filters">
          <For each={state.customMatches()} keyed={(entry) => entry.folder.expression}>
            {(entry) => (
              <button
                type="button"
                class="chip"
                title={entry().saved ? "Open query" : "Add query to this space"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => state.openCustom(entry().folder)}
              >
                <Icon icon={entry().saved ? Bookmark : Plus} size={12} />
                <span class="chip-label">{entry().folder.name}</span>
              </button>
            )}
          </For>
          <Show
            when={
              !state.exactCustom() &&
              state.draft() &&
              (state.partial() || state.expectsOperand())
            }
          >
            <For each={state.suggestions()} keyed={(category) => category.tag}>
              {(category) => (
                <button
                  type="button"
                  class="chip"
                  data-sidebar-tag={category().term ? undefined : category().tag}
                  data-drop-target={
                    state.dropTarget() === `tag:${category().tag}` ? "" : undefined
                  }
                  aria-label={`Use filter ${category().tag}`}
                  title={category().tag}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => state.insertTag(category().tag, category().term)}
                  onDragOver={(event) => {
                    if (category().term || !state.draggedTab() || !app.ready()) return;
                    event.preventDefault();
                    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
                    state.setDropTarget(`tag:${category().tag}`);
                  }}
                  onDragLeave={(event) => state.leaveDropTarget(event)}
                  onDrop={(event) => {
                    const dragged = state.draggedTab();
                    const ref = parseTabKey(dragged);
                    if (category().term || ref?.type !== "note" || !app.ready()) return;
                    event.preventDefault();
                    app.tagNote(ref.id, category().tag);
                    state.endDrag();
                  }}
                >
                  <span
                    class={[
                      "tag-icon",
                      tagColorClass(category().color),
                      tagForeground(category().color),
                    ]}
                  >
                    <Icon icon={tagIcons[category().icon]} size={11} />
                  </span>
                  <span class="chip-label">{category().tag}</span>
                </button>
              )}
            </For>
          </Show>
        </div>
      </Show>

      <Show when={state.draft() && !state.exactCustom() && (parsed().valid || parsed().previewable)}>
        <div class="draft-results scroll-on-move">
          <QueryFolder
            name={state.draft()}
            expression={state.draft()}
            activeId={app.active()}
          />
        </div>
      </Show>
    </section>
  );
}
