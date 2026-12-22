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
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/solid/collapsible";
import { ChevronRight, Pin, Plus, X } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { Dynamic } from "@solidjs/web";
import { valueToText, type PropertyEntry, type PropertyValue } from "@nox/core/properties";
import { rankSearchItems, searchTerms } from "@nox/query/fuzzySearch";
import type { Note } from "@nox/core/notes";
import { isEmptyValue } from "@nox/property-types/scalars";
import { cn } from "@nox/ui/cn";
import { Icon } from "@nox/ui/Icon";
import {
  propertyBody,
  propertyCount,
  propertyName,
  propertyRow,
  propertyValue,
} from "./propertyStyles";
import {
  propertyAddButton,
  propertyIconButton,
  propertyInput,
} from "@nox/property-types/styles";
import {
  creatableChoices,
  describeType,
  propertyIcon,
} from "./propertySettingsModel";
import "@nox/property-types/properties.css";
import { useServices } from "@nox/core/extensions";

const openKey = "nox:properties-open";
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

function PropertyRow(props: {
  entry: PropertyEntry;
  note: Note;
  autofocus?: boolean;
  onRemove: () => void;
  onStamp?: () => void;
  stampDragMime?: string;
  onSettle: () => void;
  announce: (message: string) => void;
}) {
  const services = useServices();
  const property = () => props.entry.property;
  const value = () => services.properties.read(props.note, property().id);
  const set = (next: PropertyValue | undefined) => {
    if (!services.propertyActions.setProperty(props.note.id, property().id, next))
      props.announce(`Couldn't save ${property().name}`);
    else props.onSettle();
  };

  return (
    <div
      class={propertyRow}
      data-type={property().type.id}
      draggable={props.stampDragMime ? "true" : undefined}
      onDragStart={(event) => {
        if (!props.stampDragMime || !event.dataTransfer) return;
        event.dataTransfer.setData(props.stampDragMime, property().id);
        event.dataTransfer.effectAllowed = "copy";
      }}
    >
      <span
        class={cn(
          propertyName,
          props.stampDragMime && "cursor-grab group-active/row:cursor-grabbing",
        )}
        title={
          props.stampDragMime
            ? `${property().name} · ${describeType(services.properties, property().type)} (drag onto canvas to place stamp)`
            : `${property().name} · ${describeType(services.properties, property().type)}`
        }
      >
        <Icon icon={propertyIcon(services.properties, property())} size={12} />
        <span class="truncate">{property().name}</span>
      </span>
      <span class={propertyValue}>
        <Dynamic
          component={property().render(property().type)}
          note={props.note}
          property={property()}
          value={value()}
          place="panel"
          autofocus={props.autofocus}
          announce={props.announce}
          onChange={set}
        />
      </span>
      <Show when={props.onStamp}>
        {(onStamp) => (
          <button
            type="button"
            class={cn(propertyIconButton, "enabled:hover:bg-field-hover enabled:hover:text-surface-fg opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100", "property-stamp-btn")}
            aria-label={`Place ${property().name} stamp on canvas`}
            title={`Place ${property().name} stamp on canvas`}
            disabled={!services.library.ready()}
            onClick={() => onStamp()()}
          >
            <Icon icon={Pin} size={11} />
          </button>
        )}
      </Show>
      <button
        type="button"
        class={cn(propertyIconButton, "enabled:hover:bg-field-hover enabled:hover:text-surface-fg opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100", "property-remove")}
        aria-label={`Remove ${property().name} from this note`}
        title="Remove property"
        disabled={!services.library.ready()}
        onClick={props.onRemove}
      >
        <Icon icon={X} size={11} />
      </button>
    </div>
  );
}

/** Finds a property by name, or creates one of a chosen type, and adds it. */
function AddProperty(props: {
  available: PropertyEntry[];
  onAdd: (entry: PropertyEntry) => void;
}) {
  const services = useServices();
  const [editing, setEditing] = createSignal(false);
  const [text, setText] = createSignal("");
  const controller = createAutocompleteController();
  let chosen: string | null = null;

  const suggestions = createMemo(() =>
    rankSearchItems(props.available, searchTerms(text()), (entry) => entry.property.name).slice(0, 8),
  );
  const typed = () => text().trim();
  const exists = () =>
    services.properties
      .all()
      .some((entry) => entry.property.name.toLowerCase() === typed().toLowerCase());
  const choices = createMemo(() => creatableChoices(services.properties));
  const close = () => {
    chosen = null;
    setText("");
    setEditing(false);
  };

  const submit = (value: string) => {
    const choice = chosen;
    if (choice?.startsWith("create:")) {
      const index = Number(choice.slice("create:".length));
      const spec = choices()[index];
      const created = spec && services.propertyActions.createProperty(typed(), spec.type);
      const entry = created && services.properties.get(created.id);
      if (!entry) {
        chosen = null;
        return;
      }
      props.onAdd(entry);
    } else {
      const entry =
        props.available.find((item) => item.property.id === choice) ??
        props.available.find(
          (item) => item.property.name.toLowerCase() === value.trim().toLowerCase(),
        );
      if (entry) props.onAdd(entry);
    }
    close();
  };

  return (
    <Show
      when={editing()}
      fallback={
        <button
          type="button"
          class={cn(
            propertyAddButton,
            "mt-0.5 px-2 enabled:hover:bg-field-hover enabled:hover:text-surface-fg",
          )}
          disabled={!services.library.ready()}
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
          class={cn(propertyInput, "mt-0.5 h-[22px] w-[min(260px,100%)] flex-none px-2")}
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
            <For each={suggestions()} keyed={(entry) => entry.property.id}>
              {(entry) => (
                <AutocompleteItem value={entry().property.id} label={entry().property.name}>
                  <Icon icon={propertyIcon(services.properties, entry().property)} size={12} />
                  <span class="flex-1">{entry().property.name}</span>
                  <span class="text-[11px] text-fg-faint in-data-highlighted:text-inherit in-data-highlighted:opacity-75">
                    {describeType(services.properties, entry().property.type)}
                  </span>
                </AutocompleteItem>
              )}
            </For>
            <Show when={typed() && !exists()}>
              <AutocompleteGroup>
                <AutocompleteGroupLabel class="px-[9px] pt-1.5 pb-[3px] text-[11px] text-fg-faint">
                  Create “{typed()}” as
                </AutocompleteGroupLabel>
                <For
                  each={choices().map((choice, index) => ({ ...choice, index }))}
                  keyed={(choice) => choice.index}
                >
                  {(choice) => (
                    <AutocompleteItem value={`create:${choice().index}`} label={typed()}>
                      <Icon icon={choice().icon} size={12} />
                      {choice().label}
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
  /** Always open, without the disclosure header (for popovers / canvas header). */
  expanded?: boolean;
  /** Optional action to place an individual property stamp onto the canvas. */
  onStamp?: (propertyId: string) => void;
  /** Optional drag MIME type so property rows can be dragged onto the canvas. */
  stampDragMime?: string;
}) {
  const services = useServices();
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

  const hasValue = (entry: PropertyEntry) => {
    const value = services.properties.read(props.note, entry.property.id);
    const spec = services.properties.spec(entry.property.type.id);
    return value !== undefined && !(spec?.isEmpty?.(value) ?? isEmptyValue(value));
  };
  const editable = createMemo(() =>
    services.properties.visible().filter((entry) => entry.property.access === "editable"),
  );
  // Created, modified and derived properties: shown, never edited.
  const automatic = createMemo(() =>
    services.properties.visible().filter((entry) => entry.property.access === "readonly"),
  );
  const filled = createMemo(() => editable().filter(hasValue));
  const shown = createMemo(() => {
    if (keptFor !== props.note.id) {
      kept.clear();
      keptFor = props.note.id;
    }
    const added = pendingIds();
    return editable().filter((entry) => {
      const id = entry.property.id;
      const visible =
        entry.property.hideWhenEmpty === false ||
        kept.has(id) ||
        added.includes(id) ||
        hasValue(entry);
      if (visible) kept.add(id);
      return visible;
    });
  });
  const available = createMemo(() =>
    editable().filter((entry) => !shown().some((item) => item.property.id === entry.property.id)),
  );

  const announce = (text: string) => {
    setMessage("");
    queueMicrotask(() => setMessage(text));
  };
  const add = (entry: PropertyEntry) => {
    const { id, name, type } = entry.property;
    const note = props.note.id;
    setPending((current) => {
      const ids = current.note === note ? current.ids : [];
      return { note, ids: ids.includes(id) ? ids : [...ids, id] };
    });
    setFocusId(id);
    const initial = services.properties.spec(type.id)?.initial;
    if (initial !== undefined) services.propertyActions.setProperty(props.note.id, id, initial);
    announce(`Added ${name}`);
  };
  const remove = (entry: PropertyEntry) => {
    const { id, name } = entry.property;
    // Forget the row before the value changes, so the recomputed list drops it.
    kept.delete(id);
    if (
      services.properties.read(props.note, id) !== undefined &&
      !services.propertyActions.setProperty(props.note.id, id, undefined)
    ) {
      kept.add(id);
      announce(`Couldn't remove ${name}`);
      return;
    }
    setPending((current) => ({
      ...current,
      ids: current.ids.filter((item) => item !== id),
    }));
    announce(`Removed ${name}`);
  };

  const body = (collapsible: boolean) => (
    <div
      class={cn(
        propertyBody,
        collapsible && "max-h-[min(45vh,480px)] overflow-y-auto",
      )}
    >
      <For each={shown()} keyed={(entry) => entry.property.id}>
        {(entry) => (
          <PropertyRow
            entry={entry()}
            note={props.note}
            autofocus={focusId() === entry().property.id}
            announce={announce}
            onSettle={() => focusId() === entry().property.id && setFocusId(null)}
            onRemove={() => remove(entry())}
            onStamp={props.onStamp ? () => props.onStamp?.(entry().property.id) : undefined}
            stampDragMime={props.stampDragMime}
          />
        )}
      </For>
      <AddProperty available={available()} onAdd={add} />
      <Show when={automatic().length}>
        <dl class="mt-1 flex flex-wrap gap-x-3.5 gap-y-0.5 border-t border-dashed border-border px-1 pt-1.5 text-[11px] text-fg-faint">
          <For each={automatic()} keyed={(entry) => entry.property.id}>
            {(entry) => {
              const display = () => {
                const value = services.properties.read(props.note, entry().property.id);
                const spec = services.properties.spec(entry().property.type.id);
                const empty =
                  value === undefined ||
                  value === false ||
                  (spec?.isEmpty?.(value) ?? isEmptyValue(value));
                if (empty) return entry().property.hideWhenEmpty === false ? "—" : undefined;
                return valueToText(services.properties.spec, entry().property.type, value);
              };
              return (
                <Show when={display()}>
                  {(text) => (
                    <div class="inline-flex gap-[5px]">
                      <dt>{entry().property.name}</dt>
                      <dd class="text-surface-muted tabular-nums">{text()}</dd>
                    </div>
                  )}
                </Show>
              );
            }}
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
        <div class={cn("note-properties flex-none text-[12px]", props.class)} data-expanded="">
          {body(false)}
        </div>
      }
    >
      <Collapsible
        class={cn("note-properties flex-none text-[12px]", props.class)}
        open={panelOpen()}
        onOpenChange={(open: boolean) => setPanelOpen(open)}
        onKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
      >
        <CollapsibleTrigger class="group/trigger inline-flex h-6 cursor-default items-center gap-[5px] rounded-sm pr-2 pl-1 font-medium text-surface-muted hover:bg-field-hover hover:text-surface-fg">
          <Icon
            icon={ChevronRight}
            size={12}
            class="transition-[rotate] duration-160 ease-out group-aria-expanded/trigger:rotate-90"
          />
          Properties
          <Show when={filled().length}>
            <span class={propertyCount} aria-label={`${filled().length} set`}>
              {filled().length}
            </span>
          </Show>
        </CollapsibleTrigger>
        <CollapsiblePanel class="h-[var(--collapsible-panel-height,auto)] overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-starting-style:h-0">
          {body(true)}
        </CollapsiblePanel>
      </Collapsible>
    </Show>
  );
}
