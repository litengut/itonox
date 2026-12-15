/** @jsxImportSource @solidjs/web */
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  createAutocompleteController,
} from "@ui-sdk/solid/autocomplete";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/solid/collapsible";
import { Input } from "@ui-sdk/solid/input";
import {
  Check,
  ChevronRight,
  CircleChevronDown,
  ExternalLink,
  GripVertical,
  Plus,
  X,
} from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { rankSearchItems, searchTerms } from "@itonox/properties/fuzzySearch";
import type { Note } from "@itonox/notes";
import { defaultTagColor, tagColorClass, tagForeground, tagIcons } from "@itonox/properties/sidebarModel";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { checkbox, checkboxIndicator } from "@itonox/ui/styles";
import {
  asList,
  findOption,
  findOptionByName,
  isEditable,
  isTagsDefinition,
  isEmptyValue,
  moveItem,
  parseScalar,
  removeItem,
  replaceItem,
  scalarInputText,
  scalarTypeOf,
} from "./edit";
import { createChoices, describeType, propertyIcon, typeIcon } from "./propertySettingsModel";
import { propertyText, readProperty } from "./model";
import type {
  PropertyDefinition,
  PropertyOption,
  PropertyValue,
  Scalar,
  ScalarType,
} from "./types";
import "./properties.css";

const openKey = "itonox:properties-open";
function storedOpen() {
  try {
    return localStorage.getItem(openKey) === "true";
  } catch {
    return false;
  }
}
const [panelOpen, setPanelOpenSignal] = createSignal(storedOpen());
function setPanelOpen(open: boolean) {
  setPanelOpenSignal(open);
  try {
    localStorage.setItem(openKey, String(open));
  } catch {}
}

export function OptionChip(props: {
  option: PropertyOption;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const color = () => props.option.color ?? defaultTagColor(props.option.name);
  return (
    <span class={cn("property-chip", tagColorClass(color()), tagForeground(color()))}>
      <Show when={props.option.icon}>
        {(icon) => <Icon icon={tagIcons[icon()]} size={11} />}
      </Show>
      <span class="property-chip-label">{props.option.name}</span>
      <Show when={props.onRemove}>
        <button
          type="button"
          class="property-chip-remove"
          aria-label={props.removeLabel ?? `Remove ${props.option.name}`}
          onClick={() => props.onRemove?.()}
        >
          <Icon icon={X} size={10} strokeWidth={2.5} />
        </button>
      </Show>
    </span>
  );
}

/** A one-line field that commits on Enter or blur and reverts on Escape. */
function ScalarEditor(props: {
  type: ScalarType;
  value: Scalar | undefined;
  label: string;
  autofocus?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onCommit: (value: Scalar | undefined) => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = createSignal<string | null>(null);
  const [error, setError] = createSignal("");
  const text = () => draft() ?? scalarInputText(props.value);
  let cancelBlur = false;

  const commit = (input?: EventTarget | null) => {
    const current = draft();
    if (current === null) return true;
    // A date input reports "" while only part of the date is typed; that
    // must not read as clearing the value.
    if (
      input instanceof HTMLInputElement &&
      input.type === "date" &&
      input.validity.badInput
    ) {
      setError("Enter a full date");
      return false;
    }
    const parsed = parseScalar(props.type, current);
    if (!parsed.ok) {
      setError(parsed.error);
      return false;
    }
    setDraft(null);
    setError("");
    if (parsed.value !== props.value) props.onCommit(parsed.value);
    return true;
  };
  const cancel = () => {
    setDraft(null);
    setError("");
    props.onCancel?.();
  };

  const check = () => (
    <Checkbox
      class={cn(checkbox, "property-checkbox")}
      aria-label={props.label}
      checked={props.value === true}
      disabled={props.disabled}
      onCheckedChange={(checked: boolean | "indeterminate") =>
        props.onCommit(checked === true)
      }
    >
      <CheckboxIndicator class={checkboxIndicator}>
        <Icon icon={Check} size={11} strokeWidth={3} />
      </CheckboxIndicator>
    </Checkbox>
  );

  return (
    <Show when={props.type !== "checkbox"} fallback={check()}>
      <span class="property-field" data-invalid={error() ? "" : undefined}>
        <Input
          class="property-input"
          type={props.type === "date" ? "date" : "text"}
          inputmode={
            props.type === "number" ? "decimal" : props.type === "url" ? "url" : undefined
          }
          aria-label={props.label}
          aria-invalid={error() ? "true" : undefined}
          title={error() || undefined}
          placeholder={
            props.placeholder ?? (props.type === "url" ? "example.com" : "Empty")
          }
          autofocus={props.autofocus}
          disabled={props.disabled}
          value={text()}
          onValueChange={(value: string) => {
            setDraft(value);
            if (error()) setError("");
          }}
          onKeyDown={(event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              commit(event.currentTarget);
            } else if (event.key === "Escape") {
              event.preventDefault();
              cancelBlur = true;
              cancel();
              (event.currentTarget as HTMLElement).blur();
              cancelBlur = false;
            }
          }}
          onBlur={(event: FocusEvent) => {
            if (cancelBlur || !commit(event.currentTarget)) return;
            if (props.value === undefined && draft() === null) props.onCancel?.();
          }}
        />
        <Show
          when={
            props.type === "url" &&
            /^https?:\/\//i.test(String(props.value)) &&
            draft() === null
          }
        >
          <a
            class="property-link"
            href={String(props.value)}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${props.label}`}
            title="Open link"
          >
            <Icon icon={ExternalLink} size={12} />
          </a>
        </Show>
        <Show when={error()}>
          <span class="property-error" role="alert">
            {error()}
          </span>
        </Show>
      </span>
    </Show>
  );
}

/** Searchable option list that can create an option from the typed name. */
function OptionPicker(props: {
  def: PropertyDefinition;
  exclude: readonly Scalar[];
  label: string;
  autofocus?: boolean;
  onPick: (option: PropertyOption) => void;
  onClose?: () => void;
}) {
  const app = useApp();
  const [text, setText] = createSignal("");
  const controller = createAutocompleteController();
  let chosen: string | null = null;

  const available = createMemo(() =>
    (isTagsDefinition(props.def) ? app.tagOptions() : props.def.options ?? []).filter(
      (option) => !props.exclude.includes(option.id),
    ),
  );
  const suggestions = createMemo(() =>
    rankSearchItems(available(), searchTerms(text()), (option) => option.name).slice(0, 8),
  );
  const typed = () => text().trim();
  const canCreate = () => !!typed() && !findOptionByName(props.def, typed());

  const pick = (value: string) => {
    let option = chosen?.startsWith("create:")
      ? undefined
      : findOption(props.def, chosen ?? "") ?? findOptionByName(props.def, value);
    if (!option && value.trim())
      option =
        app.addPropertyOption(
          props.def.id,
          chosen?.startsWith("create:") ? chosen.slice(7) : value.trim(),
        ) ?? undefined;
    chosen = null;
    setText("");
    if (option && !props.exclude.includes(option.id)) props.onPick(option);
  };

  return (
    <Autocomplete
      controller={controller}
      value={text()}
      onValueChange={(value, details) => {
        chosen = details.item ? details.item.value : null;
        setText(value);
      }}
      onSubmit={(value, details) => {
        details.event?.preventDefault();
        pick(value);
      }}
      filter={false}
      openOnFocus
      autoHighlight
      submitOnSelect
    >
      <AutocompleteInput
        class="property-input property-option-input"
        aria-label={props.label}
        placeholder={props.def.options?.length ? "Choose…" : "Add option…"}
        autofocus={props.autofocus}
        disabled={!app.ready()}
        onKeyDown={(event: KeyboardEvent) => {
          event.stopPropagation();
          if (event.key === "Escape" && !controller.isOpen()) props.onClose?.();
        }}
        onBlur={(event: FocusEvent) => {
          if (
            event.relatedTarget instanceof Element &&
            event.relatedTarget.closest(".property-popup")
          )
            return;
          setText("");
          props.onClose?.();
        }}
      />
      <AutocompleteContent class="property-popup" align="start">
        <AutocompleteList>
          <For each={suggestions()} keyed={(option) => option.id}>
            {(option) => (
              <AutocompleteItem value={option().id} label={option().name}>
                <span
                  class={cn(
                    "note-tag-dot",
                    tagColorClass(option().color ?? defaultTagColor(option().name)),
                  )}
                />
                {option().name}
              </AutocompleteItem>
            )}
          </For>
          <Show when={canCreate()}>
            <AutocompleteItem value={`create:${typed()}`} label={typed()}>
              <Icon icon={Plus} size={12} />
              Create {isTagsDefinition(props.def) ? "tag" : "option"} “{typed()}”
            </AutocompleteItem>
          </Show>
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}

function ChoiceEditor(props: {
  def: PropertyDefinition;
  value: PropertyValue | undefined;
  autofocus?: boolean;
  onChange: (value: PropertyValue | undefined) => void;
}) {
  const multiple = () => props.def.type === "multi-select";
  const selected = () => asList(props.value);
  const [picking, setPicking] = createSignal(!!props.autofocus);
  const showPicker = () => picking() || (!multiple() && !selected().length);

  return (
    <span class="property-choices">
      <For each={selected()}>
        {(id) => (
          <Show
            when={findOption(props.def, id)}
            fallback={<span class="property-chip property-chip-missing">{String(id)}</span>}
          >
            {(option) => (
              <OptionChip
                option={option()}
                removeLabel={`Remove ${option().name} from ${props.def.name}`}
                onRemove={() => {
                  const next = selected().filter((item) => item !== id);
                  props.onChange(multiple() ? next : undefined);
                }}
              />
            )}
          </Show>
        )}
      </For>
      <Show
        when={showPicker()}
        fallback={
          <button
            type="button"
            class="property-add-inline"
            aria-label={
              multiple() ? `Add to ${props.def.name}` : `Change ${props.def.name}`
            }
            onClick={() => setPicking(true)}
          >
            <Icon icon={multiple() ? Plus : CircleChevronDown} size={12} />
          </button>
        }
      >
        <OptionPicker
          def={props.def}
          exclude={selected()}
          label={`${props.def.name} option`}
          autofocus={picking()}
          onPick={(option) => {
            props.onChange(multiple() ? [...selected(), option.id] : option.id);
            if (!multiple()) setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      </Show>
    </span>
  );
}

function ListEditor(props: {
  def: PropertyDefinition;
  value: PropertyValue | undefined;
  autofocus?: boolean;
  onChange: (value: PropertyValue | undefined) => void;
  announce: (message: string) => void;
}) {
  const itemType = () => scalarTypeOf(props.def);
  const items = () => asList(props.value);
  const [adding, setAdding] = createSignal(
    itemType() !== "checkbox" && !!props.autofocus && !items().length,
  );
  const [collapsed, setCollapsed] = createSignal(items().length > 5);
  const [dragFrom, setDragFrom] = createSignal<number | null>(null);
  const [dropAt, setDropAt] = createSignal<number | null>(null);
  let list!: HTMLOListElement;

  const write = (next: Scalar[]) => props.onChange(next.length ? next : undefined);
  const move = (from: number, to: number, focus = true) => {
    if (to < 0 || to >= items().length || from === to) return;
    write(moveItem(items(), from, to));
    props.announce(`Moved to position ${to + 1} of ${items().length}`);
    if (focus)
      queueMicrotask(() =>
        list.querySelector<HTMLElement>(`[data-handle="${to}"]`)?.focus(),
      );
  };
  const add = () => {
    if (itemType() === "checkbox") write([...items(), false]);
    else setAdding(true);
  };

  return (
    <div class="property-list">
      <Show when={items().length > 1}>
        <button
          type="button"
          class="property-add-item"
          aria-expanded={collapsed() ? "false" : "true"}
          onClick={() => setCollapsed(!collapsed())}
        >
          <Icon icon={ChevronRight} size={11} class={collapsed() ? "" : "rotate-90"} />
          {items().length} items
        </button>
      </Show>
      <Show when={!collapsed() || items().length <= 1}>
        <ol class="property-list-items" ref={list}>
          <For each={items()} keyed={false}>
            {(item, index) => (
              <li
                class="property-list-item"
                data-dragging={dragFrom() === index ? "" : undefined}
                data-drop={dropAt() === index && dragFrom() !== index ? "" : undefined}
                onDragOver={(event: DragEvent) => {
                  if (dragFrom() === null) return;
                  event.preventDefault();
                  setDropAt(index);
                }}
                onDrop={(event: DragEvent) => {
                  event.preventDefault();
                  const from = dragFrom();
                  setDragFrom(null);
                  setDropAt(null);
                  if (from !== null) move(from, index, false);
                }}
              >
                <button
                  type="button"
                  class="property-handle"
                  draggable="true"
                  data-handle={index}
                  aria-label={`Item ${index + 1} of ${
                    items().length
                  }. Press Up or Down to move`}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  onDragStart={(event: DragEvent) => {
                    setDragFrom(index);
                    event.dataTransfer?.setData("text/plain", String(item()));
                    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDropAt(null);
                  }}
                  onKeyDown={(event: KeyboardEvent) => {
                    const delta =
                      event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                    if (!delta) return;
                    event.preventDefault();
                    event.stopPropagation();
                    move(index, index + delta);
                  }}
                >
                  <Icon icon={GripVertical} size={12} />
                </button>
                <ScalarEditor
                  type={itemType()}
                  value={item()}
                  label={`${props.def.name} item ${index + 1}`}
                  onCommit={(value) =>
                    write(
                      value === undefined
                        ? removeItem(items(), index)
                        : replaceItem(items(), index, value),
                    )
                  }
                />
                <button
                  type="button"
                  class="property-icon-button"
                  aria-label={`Remove item ${index + 1} from ${props.def.name}`}
                  onClick={() => write(removeItem(items(), index))}
                >
                  <Icon icon={X} size={11} />
                </button>
              </li>
            )}
          </For>
        </ol>
        <Show
          when={adding()}
          fallback={
            <button type="button" class="property-add-item" onClick={add}>
              <Icon icon={Plus} size={11} /> Add item
            </button>
          }
        >
          <ScalarEditor
            type={itemType()}
            value={undefined}
            label={`New ${props.def.name} item`}
            placeholder="New item"
            autofocus
            onCommit={(value) => {
              if (value !== undefined) write([...items(), value]);
            }}
            onCancel={() => setAdding(false)}
          />
        </Show>
      </Show>
    </div>
  );
}

function PropertyRow(props: {
  def: PropertyDefinition;
  note: Note;
  autofocus?: boolean;
  onRemove: () => void;
  onSettle: () => void;
  announce: (message: string) => void;
}) {
  const app = useApp();
  const value = () => readProperty(props.note, props.def);
  const set = (next: PropertyValue | undefined) => {
    if (!app.setProperty(props.note.id, props.def.id, next))
      props.announce(`Couldn't save ${props.def.name}`);
    else props.onSettle();
  };
  const scalar = () => {
    const current = value();
    return Array.isArray(current) ? current[0] : current;
  };

  return (
    <div class="property-row" data-type={props.def.type}>
      <span
        class="property-name"
        title={`${props.def.name} · ${describeType(props.def.type, props.def.itemType)}`}
      >
        <Icon icon={propertyIcon(props.def)} size={12} />
        <span class="property-name-text">{props.def.name}</span>
      </span>
      <span class="property-value">
        <Show
          when={props.def.type === "select" || props.def.type === "multi-select"}
          fallback={
            <Show
              when={props.def.type === "array"}
              fallback={
                <ScalarEditor
                  type={scalarTypeOf(props.def)}
                  value={scalar()}
                  label={props.def.name}
                  autofocus={props.autofocus}
                  disabled={!app.ready()}
                  onCommit={set}
                />
              }
            >
              <ListEditor
                def={props.def}
                value={value()}
                autofocus={props.autofocus}
                onChange={set}
                announce={props.announce}
              />
            </Show>
          }
        >
          <ChoiceEditor
            def={props.def}
            value={value()}
            autofocus={props.autofocus}
            onChange={set}
          />
        </Show>
      </span>
      <button
        type="button"
        class="property-icon-button property-remove"
        aria-label={`Remove ${props.def.name} from this note`}
        title="Remove property"
        disabled={!app.ready()}
        onClick={props.onRemove}
      >
        <Icon icon={X} size={11} />
      </button>
    </div>
  );
}

/** Finds a property by name, or creates one of a chosen type, and adds it. */
function AddProperty(props: {
  available: PropertyDefinition[];
  onAdd: (def: PropertyDefinition) => void;
}) {
  const app = useApp();
  const [editing, setEditing] = createSignal(false);
  const [text, setText] = createSignal("");
  const controller = createAutocompleteController();
  let chosen: string | null = null;

  const suggestions = createMemo(() =>
    rankSearchItems(props.available, searchTerms(text()), (def) => def.name).slice(0, 8),
  );
  const typed = () => text().trim();
  const exists = () =>
    app
      .propertyDefinitions()
      .some((def) => def.name.toLowerCase() === typed().toLowerCase());
  const close = () => {
    chosen = null;
    setText("");
    setEditing(false);
  };

  const submit = (value: string) => {
    const choice = chosen;
    if (choice?.startsWith("create:")) {
      const index = Number(choice.slice("create:".length));
      const spec = createChoices[index];
      const created = spec && app.createProperty(typed(), spec.type, spec.itemType);
      if (!created) {
        chosen = null;
        return;
      }
      props.onAdd(created);
    } else {
      const def =
        props.available.find((item) => item.id === choice) ??
        props.available.find(
          (item) => item.name.toLowerCase() === value.trim().toLowerCase(),
        );
      if (def) props.onAdd(def);
    }
    close();
  };

  return (
    <Show
      when={editing()}
      fallback={
        <button
          type="button"
          class="property-add"
          disabled={!app.ready()}
          onClick={() => setEditing(true)}
        >
          <Icon icon={Plus} size={12} /> Add property
        </button>
      }
    >
      <Autocomplete
        controller={controller}
        value={text()}
        onValueChange={(value, details) => {
          if (details.item) chosen = details.item.value;
          else {
            chosen = null;
            setText(value);
          }
        }}
        onSubmit={(value, details) => {
          details.event?.preventDefault();
          submit(value);
        }}
        filter={false}
        openOnFocus
        autoHighlight
        submitOnSelect
      >
        <AutocompleteInput
          class="property-input property-add-input"
          aria-label="Property name"
          placeholder="Find or create a property"
          autofocus
          onKeyDown={(event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key === "Escape" && !controller.isOpen()) close();
          }}
          onBlur={(event: FocusEvent) => {
            if (
              event.relatedTarget instanceof Element &&
              event.relatedTarget.closest(".property-popup")
            )
              return;
            close();
          }}
        />
        <AutocompleteContent class="property-popup" align="start">
          <AutocompleteList>
            <For each={suggestions()} keyed={(def) => def.id}>
              {(def) => (
                <AutocompleteItem value={def().id} label={def().name}>
                  <Icon icon={propertyIcon(def())} size={12} />
                  <span class="property-popup-name">{def().name}</span>
                  <span class="property-popup-hint">{describeType(def().type, def().itemType)}</span>
                </AutocompleteItem>
              )}
            </For>
            <Show when={typed() && !exists()}>
              <AutocompleteGroup>
                <AutocompleteGroupLabel class="property-popup-group">
                  Create “{typed()}” as
                </AutocompleteGroupLabel>
                <For
                  each={createChoices.map((choice, index) => ({ ...choice, index }))}
                  keyed={(choice) => choice.index}
                >
                  {(choice) => (
                    <AutocompleteItem value={`create:${choice().index}`} label={typed()}>
                      <Icon icon={typeIcon[choice().type]} size={12} />
                      {describeType(choice().type, choice().itemType)}
                    </AutocompleteItem>
                  )}
                </For>
              </AutocompleteGroup>
            </Show>
          </AutocompleteList>
        </AutocompleteContent>
      </Autocomplete>
    </Show>
  );
}

/**
 * The note's properties: a collapsible list of inline editors, read-only
 * automatic fields, and a search box to add or create properties. Tags stay
 * in the quick tag strip, so they are left out here.
 */
export function NoteProperties(props: {
  note: Note;
  class?: string;
  /** Always open, without the disclosure header (for popovers). */
  expanded?: boolean;
}) {
  const app = useApp();
  // Properties added to this note that may still be empty, scoped to the note
  // so they don't leak into the next one when the panel is reused.
  const [pending, setPending] = createSignal<{ note: string; ids: string[] }>({
    note: props.note.id,
    ids: [],
  });
  const pendingIds = () =>
    pending().note === props.note.id ? pending().ids : [];
  const [focusId, setFocusId] = createSignal<string | null>(null);
  const [message, setMessage] = createSignal("");
  // Rows already on screen stay there when their value is cleared, so editing
  // never makes a row vanish and the rows below it jump. Only the remove
  // button, or switching notes, takes a row away.
  const kept = new Set<string>();
  let keptFor = props.note.id;

  const editable = createMemo(() => app.propertyDefinitions().filter(isEditable));
  // Automatic dates and derived properties: shown, never edited.
  const automatic = createMemo(() =>
    app.propertyDefinitions().filter((def) => !isEditable(def)),
  );
  const filled = createMemo(() =>
    editable().filter((def) => !isEmptyValue(readProperty(props.note, def))),
  );
  const shown = createMemo(() => {
    if (keptFor !== props.note.id) {
      kept.clear();
      keptFor = props.note.id;
    }
    const added = pendingIds();
    return editable().filter((def) => {
      const visible =
        def.hideWhenEmpty === false ||
        kept.has(def.id) ||
        added.includes(def.id) ||
        !isEmptyValue(readProperty(props.note, def));
      if (visible) kept.add(def.id);
      return visible;
    });
  });
  const available = createMemo(() =>
    editable().filter((def) => !shown().some((item) => item.id === def.id)),
  );

  const announce = (text: string) => {
    setMessage("");
    queueMicrotask(() => setMessage(text));
  };
  const add = (def: PropertyDefinition) => {
    const note = props.note.id;
    setPending((current) => {
      const ids = current.note === note ? current.ids : [];
      return { note, ids: ids.includes(def.id) ? ids : [...ids, def.id] };
    });
    setFocusId(def.id);
    if (def.type === "checkbox") app.setProperty(props.note.id, def.id, false);
    announce(`Added ${def.name}`);
  };
  const remove = (def: PropertyDefinition) => {
    // Forget the row before the value changes, so the recomputed list drops it.
    kept.delete(def.id);
    if (
      readProperty(props.note, def) !== undefined &&
      !app.setProperty(props.note.id, def.id, undefined)
    ) {
      kept.add(def.id);
      announce(`Couldn't remove ${def.name}`);
      return;
    }
    setPending((current) => ({
      ...current,
      ids: current.ids.filter((id) => id !== def.id),
    }));
    announce(`Removed ${def.name}`);
  };

  const body = () => (
    <div class="property-body">
      <For each={shown()} keyed={(def) => def.id}>
        {(def) => (
          <PropertyRow
            def={def()}
            note={props.note}
            autofocus={focusId() === def().id}
            announce={announce}
            onSettle={() => focusId() === def().id && setFocusId(null)}
            onRemove={() => remove(def())}
          />
        )}
      </For>
      <AddProperty available={available()} onAdd={add} />
      <Show when={automatic().length}>
        <dl class="property-automatic">
          <For each={automatic()} keyed={(def) => def.id}>
            {(def) => (
              <Show
                when={
                  readProperty(props.note, def()) ??
                  (def().hideWhenEmpty === false ? "—" : undefined)
                }
              >
                {(value) => (
                  <div class="property-automatic-item">
                    <dt>{def().name}</dt>
                    <dd>{propertyText(def(), value())}</dd>
                  </div>
                )}
              </Show>
            )}
          </For>
        </dl>
      </Show>
      <span class="sr-only" aria-live="polite">
        {message()}
      </span>
    </div>
  );

  return (
    <Show
      when={!props.expanded}
      fallback={
        <div class={cn("note-properties", props.class)} data-expanded="">
          {body()}
        </div>
      }
    >
      <Collapsible
        class={cn("note-properties", props.class)}
        open={panelOpen()}
        onOpenChange={(open: boolean) => setPanelOpen(open)}
        onKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
      >
        <CollapsibleTrigger class="property-trigger">
          <Icon icon={ChevronRight} size={12} class="property-chevron" />
          Properties
          <Show when={filled().length}>
            <span class="property-count" aria-label={`${filled().length} set`}>
              {filled().length}
            </span>
          </Show>
        </CollapsibleTrigger>
        <CollapsiblePanel class="property-panel">{body()}</CollapsiblePanel>
      </Collapsible>
    </Show>
  );
}
