/** @jsxImportSource @solidjs/web */
import { Bookmark, Plus, Search } from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { parseTabKey } from "@itonox/core/spaces";
import { tagColorClass, tagForeground, tagIcons } from "@itonox/property-types/look";
import { Icon } from "@itonox/ui/Icon";
import { titleWithKey } from "@itonox/core/commands";
import { Kbd } from "@itonox/ui/Kbd";
import { QueryFolder } from "./QueryFolders";
import { useSidebar } from "../state";

/**
 * Zen's URL bar, as the tag query search: type a tag expression, pick tag
 * suggestions, see the results as a temporary folder and save it as a folder
 * in the space.
 */
export function SearchBox() {
  const app = useApp();
  const state = useSidebar();
  const error = () => !state.exactCustom() && state.parsed().error;

  return (
    <section class="search" aria-label="Tag queries">
      <div class="search-field" data-invalid={error() ? "" : undefined}>
        <Icon icon={Search} size={14} class="search-icon" />
        <input
          ref={state.setSearchInput}
          class="search-input"
          type="search"
          id="note-tag-query"
          placeholder="Search queries and tags…"
          aria-label="Search"
          aria-describedby={error() ? "note-query-error" : undefined}
          aria-invalid={error() ? "true" : "false"}
          autocomplete="off"
          spellcheck={false}
          value={state.query()}
          onInput={(event) => {
            const value = event.currentTarget.value;
            state.setQuery(value);
            state.setDraftOpen(true);
            if (
              app.savedQueries().some(({ expression }) => expression === value.trim())
            )
              state.expandQuery(value.trim(), true);
          }}
          onKeyDown={(event) => {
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
        <Show when={state.canSave()}>
          <button
            type="button"
            class="search-save"
            aria-label="Save query"
            title="Save query as a folder in this space"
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

      <Show when={error()}>
        <p class="search-error" id="note-query-error" role="alert">
          {error()}
        </p>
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
          <Show when={!state.exactCustom() && state.draft() && (state.partial() || state.expectsOperand())}>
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
                  // Keep the focus (and the caret) in the search field.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => state.insertTag(category().tag, category().term)}
                  onDragOver={(event) => {
                    if (category().term || !state.draggedTab() || !app.ready())
                      return;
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

      <Show when={state.canSave()}>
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
