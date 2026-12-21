/** @jsxImportSource @solidjs/web */
import { readTags } from "@itonox/query/tags";
import { MenuItem, MenuSeparator } from "@ui-sdk/solid/menu";
import { Filter, FilterX, X } from "lucide";
import { createMemo, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApp } from "@itonox/core/context";
import { noteTitle, type Note } from "@itonox/core/notes";
import { tagColorClass, tagForeground, tagIcons } from "@itonox/property-types/look";
import { tagLook, type SidebarTag } from "@itonox/properties/tags";
import { normalizeTag } from "@itonox/query/tagQuery";
import { TagContextMenu } from "./TagMenu";
import { Icon } from "@itonox/ui/Icon";
import { MenuIcon } from "@itonox/ui/MenuIcon";
import { AddTagInput } from "./AddTagInput";

/**
 * Editable tag strip for a note: colored tag pills with context menus,
 * hover-to-remove buttons, and an inline `+` autocomplete input to add tags.
 */
/** Default layout of a tag row. */
export const noteTagsRow = "flex flex-wrap items-center gap-[5px]";

export function NoteTags(props: {
  note: Note;
  /** Tags to display. Defaults to all tags on `props.note`. */
  tags?: readonly string[];
  class?: string;
  /** Called when a tag pill is clicked. Defaults to opening All notes filtered by `#tag`. */
  onTagClick?: (tag: string) => void;
  /** Whether a tag's filter is currently active (sets `aria-pressed` and menu label). */
  isFilterActive?: (tag: string) => boolean;
  /** Show the inline `+` add-tag button (default true). */
  showAdd?: boolean;
  /** Extra elements rendered between the tags and the `+` button (e.g. an overflow trigger). */
  children?: JSX.Element;
}) {
  const app = useApp();
  const noteTags = createMemo(() => readTags(props.note));
  const visibleTags = () => props.tags ?? noteTags();
  const handleTagClick = (tag: string) => {
    if (props.onTagClick) {
      props.onTagClick(tag);
      return;
    }
    app.setFilter(`#${tag}`);
    app.open(null);
  };

  return (
    <div class={props.class ?? noteTagsRow}>
      <For each={visibleTags()}>
        {(tag) => {
          const category = (): SidebarTag =>
            app.tagOptionsByName().get(normalizeTag(tag)) ?? tagLook(tag, []);
          const active = () => props.isFilterActive?.(tag) ?? false;
          return (
            <span class="note-card-tag">
              <TagContextMenu
                tag={category()}
                trigger={(part) => (
                  <button
                    {...part}
                    type="button"
                    class={`note-badge note-tag ${tagColorClass(category().color)} ${tagForeground(category().color)}`}
                    title={tag}
                    aria-pressed={active() ? "true" : "false"}
                    onClick={() => handleTagClick(tag)}
                  >
                    <Icon icon={tagIcons[category().icon]} size={11} />
                    <span class="note-tag-label">{tag}</span>
                  </button>
                )}
                items={
                  <>
                    <MenuItem
                      value="filter-tag"
                      onSelect={() => handleTagClick(tag)}
                    >
                      <MenuIcon icon={active() ? FilterX : Filter} />
                      {active()
                        ? "Clear tag filter"
                        : "Show notes with this tag"}
                    </MenuItem>
                    <MenuItem
                      value="remove-tag-from-note"
                      disabled={!app.ready()}
                      onSelect={() => app.toggleTag(props.note.id, tag)}
                    >
                      <MenuIcon icon={X} />
                      Remove tag from this note
                    </MenuItem>
                    <MenuSeparator />
                  </>
                }
              />
              <button
                type="button"
                class="note-card-tag-remove"
                aria-label={`Remove tag ${tag} from ${noteTitle(props.note)}`}
                title="Remove tag from this note"
                disabled={!app.ready()}
                onClick={() => app.toggleTag(props.note.id, tag)}
              >
                <Icon icon={X} size={10} strokeWidth={2.5} />
              </button>
            </span>
          );
        }}
      </For>
      {props.children}
      <Show when={props.showAdd !== false}>
        <AddTagInput
          tags={app.tagOptions()}
          noteTags={noteTags()}
          disabled={!app.ready()}
          onAdd={(tag) => app.tagNote(props.note.id, tag)}
        />
      </Show>
    </div>
  );
}
