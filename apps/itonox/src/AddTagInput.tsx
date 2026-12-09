import { useRef, useState } from "react";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  createAutocompleteController,
} from "@ui-sdk/react/autocomplete";
import { Plus } from "lucide-react";
import { BadgeButton } from "./components/ui/badge";
import { rankSearchItems, searchTerms } from "./fuzzySearch";
import { parseTags } from "./notes";
import { tagColorClass, type Category } from "./sidebarModel";

/**
 * A "+" badge that turns into a blank tag to type in. Suggestions come from
 * the existing tags; Tab fills in the highlighted one, Enter adds it, and a
 * name that matches nothing creates a new tag.
 */
export function AddTagInput({
  categories,
  noteTags,
  disabled,
  onAdd,
}: {
  categories: Category[];
  noteTags: readonly string[];
  disabled?: boolean;
  onAdd: (tag: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [controller] = useState(createAutocompleteController);
  // The controlled text lags one render behind a chosen suggestion, so
  // remember the choice for the submit that follows it.
  const chosen = useRef<string | null>(null);

  if (!editing) {
    return (
      <BadgeButton
        variant="outline"
        type="button"
        className="note-add-tag"
        aria-label="Add tag"
        title="Add tag"
        disabled={disabled}
        onClick={() => {
          setText("");
          setEditing(true);
        }}
      >
        <Plus aria-hidden="true" />
      </BadgeButton>
    );
  }

  const have = new Set(noteTags.map((tag) => tag.toLowerCase()));
  const available = categories.filter(
    ({ tag, automatic }) => !automatic && !have.has(tag.toLowerCase()),
  );
  const suggestions = rankSearchItems(
    available,
    searchTerms(text),
    ({ tag }) => tag,
  ).slice(0, 8);
  const [typed] = parseTags(text);
  const canCreate =
    !!typed &&
    !have.has(typed) &&
    !categories.some(({ tag }) => tag.toLowerCase() === typed);

  function close() {
    setEditing(false);
    setText("");
  }

  function add(value: string) {
    const existing = categories.find(
      ({ tag }) => tag.toLowerCase() === value.trim().toLowerCase(),
    );
    const tag = existing?.tag ?? parseTags(value)[0];
    if (tag && !have.has(tag.toLowerCase())) onAdd(tag);
    close();
  }

  return (
    <Autocomplete
      controller={controller}
      value={text}
      onValueChange={(value, details) => {
        chosen.current = details.item ? value : null;
        setText(value);
      }}
      onSubmit={(value, details) => {
        details.event?.preventDefault();
        add(chosen.current ?? value);
        chosen.current = null;
      }}
      filter={false}
      openOnFocus
      autoHighlight
      submitOnSelect
    >
      <AutocompleteInput
        className="note-add-tag-input"
        aria-label="New tag"
        placeholder="tag"
        autoFocus
        size={Math.max(3, text.length + 1)}
        onKeyDown={(event) => {
          if (event.key === "Tab" && !event.shiftKey) {
            const highlighted = controller.getHighlighted();
            const match = available.find(({ tag }) => tag === highlighted);
            if (match && match.tag !== text) {
              event.preventDefault();
              setText(match.tag);
            }
          } else if (event.key === "Escape" && !controller.isOpen()) {
            close();
          }
        }}
        onBlur={(event) => {
          // Focus moving into the suggestions is not leaving the field.
          if (
            event.relatedTarget instanceof Element &&
            event.relatedTarget.closest(".note-add-tag-popup")
          )
            return;
          close();
        }}
      />
      <AutocompleteContent className="note-add-tag-popup" align="start">
        <AutocompleteList>
          {suggestions.map(({ tag, color }) => (
            <AutocompleteItem
              key={tag}
              value={tag}
              className="note-add-tag-option"
            >
              <span className={`note-tag-dot ${tagColorClass(color)}`} />
              {tag}
            </AutocompleteItem>
          ))}
          {canCreate && (
            <AutocompleteItem
              value={`create:${typed}`}
              label={typed}
              className="note-add-tag-option"
            >
              <Plus size={12} aria-hidden="true" />
              Create tag “{typed}”
            </AutocompleteItem>
          )}
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}
