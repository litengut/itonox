/** @jsxImportSource @solidjs/web */
import { MenuItem, MenuSeparator } from "@ui-sdk/solid/menu";
import { Filter, FilterX, X } from "lucide";
import { createMemo, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApp } from "../app/context";
import type { Note } from "../notes";
import { plainTags, projectedTagKeys } from "../properties/edit";
import {
  defaultTagColor,
  tagColorClass,
  tagForeground,
  tagIcons,
  type Category,
} from "../sidebarModel";
import { normalizeTag } from "../tagQuery";
import { TagContextMenu } from "../tags/TagMenu";
import { TagText } from "../tags/TagText";
import { Icon } from "../ui/Icon";
import { MenuIcon } from "../ui/MenuIcon";
import { AddTagInput } from "./AddTagInput";

/**
 * Editable tag strip for a note: colored tag pills with context menus,
 * hover-to-remove buttons, and an inline `+` autocomplete input to add tags.
 * `key:value` tags projected from select properties are left to the property
 * editor so they don't show twice.
 */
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
  const projected = createMemo(() => projectedTagKeys(app.propertyDefinitions()));
  const visibleTags = createMemo(() =>
    plainTags(props.tags ?? props.note.tags ?? [], projected()),
  );
  const handleTagClick = (tag: string) => {
    if (props.onTagClick) {
      props.onTagClick(tag);
      return;
    }
    app.setFilter(`#${tag}`);
    app.open(null);
  };

  return (
    <div class={props.class ?? "note-card-tags"}>
      <For each={visibleTags()}>
        {(tag) => {
          const category = (): Category =>
            app.categoriesByName().get(normalizeTag(tag)) ?? {
              tag,
              color: defaultTagColor(tag),
              icon: "Tag",
            };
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
                    <span class="note-tag-label">
                      <TagText tag={tag} />
                    </span>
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
                aria-label={`Remove tag ${tag} from ${props.note.title}`}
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
          categories={app
            .categories()
            .filter((category) => plainTags([category.tag], projected()).length)}
          noteTags={props.note.tags ?? []}
          disabled={!app.ready()}
          onAdd={(tag) => app.tagNote(props.note.id, tag)}
        />
      </Show>
    </div>
  );
}
