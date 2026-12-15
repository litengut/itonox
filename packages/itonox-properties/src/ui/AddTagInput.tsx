/** @jsxImportSource @solidjs/web */
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  createAutocompleteController,
} from "@ui-sdk/solid/autocomplete";
import { Plus } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { rankSearchItems, searchTerms } from "@itonox/query/fuzzySearch";
import { parseTags } from "@itonox/query/tags";
import { tagColorClass } from "@itonox/property-types/look";
import { type SidebarTag } from "@itonox/properties/tags";
import { Icon } from "@itonox/ui/Icon";

/** Active autocomplete editor, mounted only while a card is adding a tag. */
function AddTagEditor(props: {
  tags: SidebarTag[];
  noteTags: readonly string[];
  onAdd: (tag: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = createSignal("");
  const controller = createAutocompleteController();
  // A chosen suggestion arrives as the new text; remember it for the submit.
  let chosen: string | null = null;

  const have = createMemo(
    () => new Set(props.noteTags.map((tag) => tag.toLowerCase())),
  );
  const available = createMemo(() =>
    props.tags.filter(({ name }) => !have().has(name.toLowerCase())),
  );
  const suggestions = createMemo(() =>
    rankSearchItems(available(), searchTerms(text()), ({ name }) => name).slice(
      0,
      8,
    ),
  );
  const typed = createMemo(() => parseTags(text())[0]);
  const canCreate = createMemo(() => {
    const value = typed();
    return (
      !!value &&
      !have().has(value) &&
      !props.tags.some(({ name }) => name.toLowerCase() === value)
    );
  });

  const add = (value: string) => {
    const existing = props.tags.find(
      ({ name }) => name.toLowerCase() === value.trim().toLowerCase(),
    );
    const tag = existing?.name ?? parseTags(value)[0];
    if (tag && !have().has(tag.toLowerCase())) props.onAdd(tag);
    props.onClose();
  };

  return (
    <Autocomplete
      controller={controller}
      value={text()}
      onValueChange={(value, details) => {
        chosen = details.item ? value : null;
        setText(value);
      }}
      onSubmit={(value, details) => {
        details.event?.preventDefault();
        add(chosen ?? value);
        chosen = null;
      }}
      filter={false}
      openOnFocus
      autoHighlight
      submitOnSelect
    >
      <AutocompleteInput
        class="note-add-tag-input"
        aria-label="New tag"
        placeholder="tag"
        autofocus
        size={Math.max(3, text().length + 1)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Tab" && !event.shiftKey) {
            const highlighted = controller.getHighlighted();
            const match = available().find(({ name }) => name === highlighted);
            if (match && match.name !== text()) {
              event.preventDefault();
              setText(match.name);
            }
          } else if (event.key === "Escape" && !controller.isOpen()) {
            props.onClose();
          }
        }}
        onBlur={(event: FocusEvent) => {
          // Focus moving into the suggestions is not leaving the field.
          if (
            event.relatedTarget instanceof Element &&
            event.relatedTarget.closest(".note-add-tag-popup")
          )
            return;
          props.onClose();
        }}
      />
      <AutocompleteContent class="note-add-tag-popup" align="start">
        <AutocompleteList>
          <For each={suggestions()} keyed={(item) => item.name}>
            {(item) => (
              <AutocompleteItem value={item().name} class="note-add-tag-option">
                <span class={`note-tag-dot ${tagColorClass(item().color)}`} />
                {item().name}
              </AutocompleteItem>
            )}
          </For>
          <Show when={canCreate()}>
            <AutocompleteItem
              value={`create:${typed()}`}
              label={typed()}
              class="note-add-tag-option"
            >
              <Icon icon={Plus} size={12} />
              Create tag “{typed()}”
            </AutocompleteItem>
          </Show>
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}

/**
 * A "+" badge that turns into a blank tag to type in. Suggestions come from
 * the existing tags; Tab fills in the highlighted one, Enter adds it, and a
 * name that matches nothing creates a new tag.
 */
export function AddTagInput(props: {
  tags: SidebarTag[];
  noteTags: readonly string[];
  disabled?: boolean;
  onAdd: (tag: string) => void;
}) {
  const [editing, setEditing] = createSignal(false);

  return (
    <Show
      when={editing()}
      fallback={
        <button
          type="button"
          class="note-badge note-add-tag"
          aria-label="Add tag"
          title="Add tag"
          disabled={props.disabled}
          onClick={() => setEditing(true)}
        >
          <Icon icon={Plus} size={12} />
        </button>
      }
    >
      <AddTagEditor
        tags={props.tags}
        noteTags={props.noteTags}
        onAdd={props.onAdd}
        onClose={() => setEditing(false)}
      />
    </Show>
  );
}
