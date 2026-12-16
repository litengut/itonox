/** @jsxImportSource @solidjs/web */
import { Bookmark, Plus, Search } from "lucide";
import { createMemo, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { titleWithKey } from "@itonox/core/commands";
import { Icon } from "@itonox/ui/Icon";
import { Kbd } from "@itonox/ui/Kbd";
import { useSidebar } from "../state";
import { QueryFolder } from "./QueryFolders";
import {
  createQueryInputState,
  QueryCompletionChips,
  QueryFeedbackBar,
  QueryHighlightOverlay,
  QueryTokenPills,
} from "./QueryHighlights";

/**
 * Zen's URL bar, as the unified query search: type text, `#tags`, properties,
 * `group:` / `sort:` / `limit:` modifiers, pick suggestions, preview live
 * results, and save as a Query in the current space.
 */
export function SearchBox() {
  const app = useApp();
  const state = useSidebar();

  const parsed = () => state.unifiedParsed();
  const hasError = () => !state.exactCustom() && !parsed().valid;

  const editor = createQueryInputState({
    query: state.query,
    setQuery: state.updateQuery,
    parsed,
    catalog: app.properties,
    tagOptions: app.tagOptions,
    enabled: () => !!state.draft() && !state.exactCustom(),
  });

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
      <div
        class="search-field"
        data-invalid={hasError() ? "" : undefined}
        onClick={() => editor.focusInput()}
      >
        <Icon icon={Search} size={14} class="search-icon flex-none" />
        <div class="flex min-w-0 flex-1 basis-0 flex-wrap items-center gap-1">
          <QueryTokenPills
            pills={editor.pills()}
            tagsByName={editor.tagsByName()}
            onRemove={editor.removePill}
          />
          <div class="relative min-w-[48px] flex-1 basis-[48px]">
            <QueryHighlightOverlay
              ref={editor.setHighlightsRef}
              raw={editor.inputText()}
              tokens={editor.inputTokens()}
              tagsByName={editor.tagsByName()}
              class="search-input"
            />
            <input
              ref={(el) => {
                editor.setInputRef(el);
                state.setSearchInput(el);
              }}
              class="search-input relative w-full bg-transparent text-transparent caret-popover-fg forced-colors:text-popover-fg"
              type="search"
              id="note-tag-query"
              placeholder={
                editor.pills().length > 0 ? "Filter…" : "Search notes, #tags, properties…"
              }
              aria-label="Search"
              aria-describedby={hasError() ? "note-query-error" : undefined}
              aria-invalid={hasError() ? "true" : "false"}
              autocomplete="off"
              spellcheck={false}
              value={editor.inputText()}
              onInput={(event) => {
                const value = event.currentTarget.value;
                editor.setInputText(value);
                state.setDraftOpen(true);
                queueMicrotask(editor.syncHighlights);
                const full = state.query().trim();
                if (app.savedQueries().some(({ expression }) => expression === full))
                  state.expandQuery(full, true);
              }}
              onClick={editor.syncHighlights}
              onKeyUp={editor.syncHighlights}
              onScroll={editor.syncHighlights}
              onKeyDown={(event) => {
                if (event.key === "Backspace") {
                  if (editor.popLastPill()) {
                    event.preventDefault();
                    return;
                  }
                }
                if (event.key === "Tab") {
                  if (editor.cycleCompletion(event.shiftKey ? -1 : 1)) {
                    event.preventDefault();
                    return;
                  }
                }
                if (event.key === " ") {
                  if (editor.consumeSpace()) {
                    event.preventDefault();
                  }
                  return;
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

      <div id="note-query-error" class="flex flex-col gap-1.5 pt-1.5 empty:hidden">
        <QueryFeedbackBar
          activeToken={state.draft() ? editor.activeToken() : undefined}
          diagnostics={state.exactCustom() ? [] : parsed().diagnostics}
          onApplyFix={editor.applyFix}
        />
        <QueryCompletionChips
          completions={editor.displayedCompletions()}
          activeIndex={editor.activeCompletionIndex()}
          tagsByName={editor.tagsByName()}
          onSelect={editor.applyCompletion}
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

      <Show when={state.customMatches().length}>
        <div class="chips" aria-label="Custom queries">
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
        </div>
      </Show>

      <Show when={state.draft() && !state.exactCustom() && parsed().valid}>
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
