/** @jsxImportSource @solidjs/web */
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  createAutocompleteController,
} from "@ui-sdk/solid/autocomplete";
import { CircleChevronDown, Plus } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import type { PropertyOption, PropertyRenderProps, Scalar } from "@nox/core/properties";
import { cn } from "@nox/ui/cn";
import { Icon } from "@nox/ui/Icon";
import { findOption, findOptionByName, type ChoiceConfig } from "../choice";
import { defaultTagColor, readLook, tagColorClass } from "../look";
import { asList } from "../scalars";
import { OptionChip } from "./OptionChip";
import { propertyChip, propertyHover, propertyIconButton, propertyInput } from "../styles";
import { useServices } from "@nox/core/extensions";

/** Options whose names match the typed words, best matches first. */
function rank(options: readonly PropertyOption[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...options];
  return options
    .filter((option) => words.every((word) => option.name.toLowerCase().includes(word)))
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(words[0] ?? "")) -
        Number(a.name.toLowerCase().startsWith(words[0] ?? "")),
    );
}

/** Searchable option list that can create an option from the typed name. */
function OptionPicker(props: {
  propertyId: string;
  config: ChoiceConfig;
  exclude: readonly Scalar[];
  label: string;
  autofocus?: boolean;
  onPick: (option: PropertyOption) => void;
  onClose?: () => void;
}) {
  const { library, notes, properties, propertyActions } = useServices();
  const [text, setText] = createSignal("");
  const controller = createAutocompleteController();
  let chosen: string | null = null;

  /** Listed options, plus (open properties) every value notes already use. */
  const known = createMemo<PropertyOption[]>(() => {
    const options = [...props.config.options];
    if (!props.config.open) return options;
    const listed = new Set(options.map((option) => option.name.toLowerCase()));
    for (const note of notes.all())
      for (const item of asList(properties.read(note, props.propertyId))) {
        const name = String(item);
        if (listed.has(name.toLowerCase())) continue;
        listed.add(name.toLowerCase());
        options.push({ id: name, name });
      }
    return options.sort((a, b) => a.name.localeCompare(b.name));
  });
  const available = createMemo(() =>
    known().filter((option) => !props.exclude.includes(option.id)),
  );
  const suggestions = createMemo(() => rank(available(), text()).slice(0, 8));
  const typed = () => text().trim();
  const canCreate = () => !!typed() && !findOptionByName({ options: known() }, typed());

  const pick = (value: string) => {
    let option = chosen?.startsWith("create:")
      ? undefined
      : findOption({ ...props.config, options: known() }, chosen ?? "") ??
        findOptionByName({ options: known() }, value);
    if (!option && value.trim())
      option =
        propertyActions.addPropertyOption(
          props.propertyId,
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
        class={cn(propertyInput, "flex-[1_1_80px]")}
        aria-label={props.label}
        placeholder={props.config.options.length ? "Choose…" : "Add option…"}
        autofocus={props.autofocus}
        disabled={!library.ready()}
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
                    tagColorClass(readLook(option()).color ?? defaultTagColor(option().name)),
                  )}
                />
                {option().name}
              </AutocompleteItem>
            )}
          </For>
          <Show when={canCreate()}>
            <AutocompleteItem value={`create:${typed()}`} label={typed()}>
              <Icon icon={Plus} size={12} />
              Create {props.config.open ? "tag" : "option"} “{typed()}”
            </AutocompleteItem>
          </Show>
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}

/**
 * Select and multi-select: the chosen options as tags; in the panel, tags
 * with a picker to add or change them.
 */
export function ChoiceRenderer(props: PropertyRenderProps & { multiple: boolean }) {
  const config = (): ChoiceConfig => {
    const type = props.property.type;
    return type.id === "select" || type.id === "multi-select"
      ? type
      : { options: [] };
  };
  const selected = () => asList(props.value);
  const [picking, setPicking] = createSignal(!!props.autofocus);
  const showPicker = () => picking() || (!props.multiple && !selected().length);
  const name = () => props.property.name;

  return (
    <span class="flex min-w-0 flex-1 flex-wrap items-center gap-1 py-0.5">
      <For each={selected()}>
        {(id) => (
          <Show
            when={
              findOption(config(), id) ??
              (config().open ? { id: String(id), name: String(id) } : undefined)
            }
            fallback={<span class={cn(propertyChip, "bg-surface-2 pr-2 text-fg-faint line-through")}>{String(id)}</span>}
          >
            {(option) => (
              <OptionChip
                option={option()}
                removeLabel={`Remove ${option().name} from ${name()}`}
                onRemove={
                  props.place === "panel" && props.onChange
                    ? () => {
                        const next = selected().filter((item) => item !== id);
                        props.onChange?.(props.multiple ? next : undefined);
                      }
                    : undefined
                }
              />
            )}
          </Show>
        )}
      </For>
      <Show when={props.place === "panel" && props.onChange}>
        <Show
          when={showPicker()}
          fallback={
            <button
              type="button"
              class={cn(propertyIconButton, propertyHover)}
              aria-label={props.multiple ? `Add to ${name()}` : `Change ${name()}`}
              onClick={() => setPicking(true)}
            >
              <Icon icon={props.multiple ? Plus : CircleChevronDown} size={12} />
            </button>
          }
        >
          <OptionPicker
            propertyId={props.property.id}
            config={config()}
            exclude={selected()}
            label={`${name()} option`}
            autofocus={picking()}
            onPick={(option) => {
              props.onChange?.(props.multiple ? [...selected(), option.id] : option.id);
              if (!props.multiple) setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        </Show>
      </Show>
    </span>
  );
}
