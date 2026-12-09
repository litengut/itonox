/** @jsxImportSource @solidjs/web */
import { createMemo, For, Show } from "solid-js";
import { useApp } from "../app/context";
import { tagIcons } from "../sidebarModel";
import { normalizeTag } from "../tagQuery";
import { dataTagText } from "../tags/dataTags";
import { FolderRow, QueryResult } from "./QueryFolders";
import { useSidebar } from "./state";

const openKey = (tag: string) => `tags:${normalizeTag(tag)}`;

/**
 * Every tag as a folder of its notes. Shown in the sidebar when tabs are on
 * top (horizontal tabs), so the sidebar is for browsing by tag. Drop a dragged
 * tab on a tag to tag that note.
 */
export function TagFolders(props: { activeId: string | null }) {
  const app = useApp();
  const state = useSidebar();
  const tags = createMemo(() =>
    app
      .categories()
      .filter((category) => !category.automatic)
      // filter() copied the array, so sorting doesn't touch the store's.
      .sort((a, b) => a.tag.localeCompare(b.tag)),
  );
  /** Notes per tag, counted for every tag but listed only for open ones. */
  const notesByTag = createMemo(() => {
    const map = new Map<string, ReturnType<typeof state.indexed>>();
    for (const entry of state.indexed())
      for (const tag of entry.tags) {
        let list = map.get(tag);
        if (!list) map.set(tag, (list = []));
        list.push(entry);
      }
    return map;
  });

  return (
    <Show when={tags().length}>
      <section class="tag-folders" aria-label="Tags">
        <h3 class="section-label">Tags</h3>
        <For each={tags()} keyed={(category) => category.tag}>
          {(category) => {
            const key = () => openKey(category().tag);
            const entries = () =>
              notesByTag().get(normalizeTag(category().tag)) ?? [];
            const canDrop = () => {
              const dragged = state.draggedTab();
              return (
                !!dragged &&
                !entries().some(({ item }) => item.id === dragged) &&
                app.notesById().has(dragged)
              );
            };
            return (
              <FolderRow
                open={state.treeOpen().has(key())}
                onOpenChange={(open) => state.toggleTree(key(), open)}
                icon={tagIcons[category().icon]}
                label={dataTagText(category().tag, app.dataTagSettingsByKey())}
                title={`#${category().tag}`}
                count={entries().length}
                attrs={{ "data-sidebar-tag": category().tag }}
                dropTarget={state.dropTarget() === `tag:${key()}`}
                onDragOver={(event) => {
                  if (!canDrop()) return;
                  event.preventDefault();
                  if (event.dataTransfer)
                    event.dataTransfer.dropEffect = "copy";
                  state.setDropTarget(`tag:${key()}`);
                }}
                onDragLeave={state.leaveDropTarget}
                onDrop={(event) => {
                  const dragged = state.draggedTab();
                  if (!dragged || !canDrop()) return;
                  event.preventDefault();
                  app.tagNote(dragged, category().tag);
                  state.endDrag();
                }}
              >
                <For each={entries()} keyed={({ item }) => item.id}>
                  {(entry) => (
                    <QueryResult
                      item={entry().item}
                      selected={entry().item.id === props.activeId}
                    />
                  )}
                </For>
                <Show when={!entries().length}>
                  <p class="hint">No notes with this tag.</p>
                </Show>
              </FolderRow>
            );
          }}
        </For>
      </section>
    </Show>
  );
}
