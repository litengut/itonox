/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { ChevronRight, Plus, SlidersHorizontal } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { TagSettings } from "@nox/properties/ui/TagSettings";
import { Button } from "@nox/ui/Button";
import { cn } from "@nox/ui/cn";
import { Icon } from "@nox/ui/Icon";
import { Select } from "@nox/ui/Select";
import { alert, fieldInput, fieldLabel, tagIcon } from "@nox/ui/styles";
import { hasOptions, optionsOf, type Property } from "@nox/core/properties";
import { isEmptyValue } from "@nox/property-types/scalars";
import { badge, chevron, rowButton, UsageCount } from "./OptionControls";
import { PropertyEditor } from "./PropertySettingsEditor";
import {
  creatableChoices,
  describeType,
  matchesQuery,
  propertyIcon,
  sortProperties,
} from "./propertySettingsModel";
import { useServices } from "@nox/core/extensions";

const sectionHead = "m-0 px-2.5 pt-2 pb-1 text-xs font-semibold text-surface-muted";

/**
 * Settings → Properties: the built-in Tags and automatic dates, then every
 * custom property with its type, options and card settings. Tags keeps its
 * own manager (appearance, groups, OneNote) inside its row.
 */
export function PropertySettings(props: {
  /** Inside the Library drawer: no card or heading; the drawer filters through `query`. */
  embedded?: boolean;
  query?: string;
  onShowNotes?: (filter: string) => void;
}) {
  const services = useServices();
  const [open, setOpen] = createSignal<string | null>(null);
  const [creating, setCreating] = createSignal(false);
  const query = () => props.query?.trim() ?? "";
  const filtering = () => query().length > 0;

  const defs = createMemo(() =>
    sortProperties(services.properties.visible().map((entry) => entry.property)),
  );
  const counts = createMemo(() => {
    const counts = new Map<string, number>();
    const notes = services.notes.all();
    for (const def of defs()) {
      if (def.id === "tags") continue;
      let count = 0;
      for (const note of notes)
        if (!isEmptyValue(services.properties.read(note, def.id))) count++;
      counts.set(def.id, count);
    }
    return counts;
  });
  // Tags stays listed while filtering: the query also filters the tags inside.
  const visible = createMemo(() =>
    defs().filter((def) => def.id === "tags" || matchesQuery(services.properties, def, query())),
  );
  // Properties of code (built-in and extension ones) list apart from the user's.
  const fixed = (def: Property) => def.owner !== "user";
  const builtIns = () => visible().filter(fixed);
  const custom = () => visible().filter((def) => !fixed(def));

  const isOpen = (id: string) => open() === id || (id === "tags" && filtering());
  const toggle = (id: string) => setOpen(open() === id ? null : id);

  const row = (def: () => Property) => (
    <PropertyRow
      def={def()}
      count={counts().get(def().id)}
      expanded={isOpen(def().id)}
      onToggle={() => toggle(def().id)}
    >
      <Show
        when={def().id === "tags"}
        fallback={<PropertyEditor def={def()} onShowNotes={props.onShowNotes} />}
      >
        <div class="flex flex-col gap-2 px-1 pt-1 pb-2">
          <PropertyEditor def={def()} />
          <TagSettings query={props.query} onShowNotes={props.onShowNotes} />
        </div>
      </Show>
    </PropertyRow>
  );

  return (
    <section
      class={
        props.embedded
          ? "flex flex-col gap-1"
          : "overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border"
      }
    >
      <div
        class={cn(
          "flex flex-wrap items-center gap-3",
          props.embedded ? "justify-end px-1" : "justify-between px-[18px] py-3.5",
        )}
      >
        <Show when={!props.embedded}>
          <div class="flex items-center gap-3">
            <div class="grid size-[34px] flex-none place-items-center rounded-md bg-field-hover text-surface-muted">
              <Icon icon={SlidersHorizontal} size={17} />
            </div>
            <div>
              <h2 class="m-0 text-[13.5px] font-semibold">Properties</h2>
              <p class="m-0 text-xs text-surface-muted">
                Fields every note can carry: tags, dates and your own properties.
              </p>
            </div>
          </div>
        </Show>
        <Show when={!creating()}>
          <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
            <Icon icon={Plus} size={13} />
            New property
          </Button>
        </Show>
      </div>

      <Show when={creating()}>
        <NewPropertyForm
          onCancel={() => setCreating(false)}
          onCreated={(def) => {
            setCreating(false);
            setOpen(def.id);
          }}
        />
      </Show>

      <div class={cn("flex flex-col", !props.embedded && "px-2 pb-2")}>
        <Show when={builtIns().length}>
          <h3 class={sectionHead}>Built-in</h3>
          <ul class="m-0 list-none p-0">
            <For each={builtIns()} keyed={(def) => def.id}>
              {(def) => row(def)}
            </For>
          </ul>
        </Show>
        <h3 class={sectionHead}>Custom</h3>
        <ul class="m-0 list-none p-0">
          <For each={custom()} keyed={(def) => def.id}>
            {(def) => row(def)}
          </For>
        </ul>
        <Show when={!custom().length}>
          <p class="m-0 px-2.5 py-1.5 text-xs text-surface-muted">
            {filtering()
              ? "No matching properties."
              : "No custom properties yet. Add one for things like status, due date or links."}
          </p>
        </Show>
      </div>
    </section>
  );
}

/** One property: a summary row that opens its editor. */
function PropertyRow(props: {
  def: Property;
  count?: number;
  expanded: boolean;
  onToggle: () => void;
  children: JSX.Element;
}) {
  const services = useServices();
  const def = () => props.def;
  return (
    <li class="rounded-sm data-open:bg-field" data-open={props.expanded ? "" : undefined}>
      <button
        type="button"
        class={rowButton}
        aria-expanded={props.expanded ? "true" : "false"}
        onClick={() => props.onToggle()}
      >
        <span class={cn(tagIcon, "bg-field-hover text-surface-muted")}>
          <Icon icon={propertyIcon(services.properties, def())} size={11} />
        </span>
        <span class="min-w-0 truncate text-[13px]">{def().name}</span>
        <span class="me-auto flex flex-wrap gap-1">
          <span class={badge}>{describeType(services.properties, def().type)}</span>
          <Show when={hasOptions(def().type) && def().id !== "tags"}>
            <span class={badge}>
              {optionsOf(def().type).length}{" "}
              {optionsOf(def().type).length === 1 ? "option" : "options"}
            </span>
          </Show>
          <Show when={def().showOnCard}>
            <span class={badge}>On cards</span>
          </Show>
        </span>
        <Show when={props.count !== undefined}>
          <UsageCount count={props.count!} />
        </Show>
        <Icon icon={ChevronRight} size={14} class={chevron} />
      </button>
      <Show when={props.expanded}>{props.children}</Show>
    </li>
  );
}

/** Name + type (+ item type for lists) for a new custom property. */
function NewPropertyForm(props: {
  onCancel: () => void;
  onCreated: (def: Property) => void;
}) {
  const services = useServices();
  const [name, setName] = createSignal("");
  const choices = createMemo(() => creatableChoices(services.properties));
  const [choiceKeyValue, setChoiceKey] = createSignal("");
  const choice = () =>
    choices().find((item) => item.key === choiceKeyValue()) ?? choices()[0];
  const [error, setError] = createSignal("");

  function create() {
    const value = name().trim();
    if (!value) return;
    const type = choice()?.type;
    const def = type && services.propertyActions.createProperty(value, type);
    if (!def) {
      setError(
        `Couldn't create “${value}”. Names must be unique and can't use : & | ! ( ) " # ,`,
      );
      return;
    }
    props.onCreated(def);
  }

  return (
    <form
      class="mx-2 mb-2 flex flex-col gap-2.5 rounded-md bg-field px-3 py-3 inset-ring inset-ring-border"
      aria-label="New property"
      onSubmit={(event) => {
        event.preventDefault();
        create();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          props.onCancel();
        }
      }}
    >
      <div class="flex flex-wrap gap-2.5">
        <label class="flex min-w-40 flex-[2] flex-col gap-1.5">
          <span class={fieldLabel}>Name</span>
          <input
            ref={(input) => queueMicrotask(() => input.focus())}
            class={cn(fieldInput, "bg-surface-2")}
            value={name()}
            placeholder="e.g. Status"
            spellcheck={false}
            onInput={(event) => {
              setName(event.currentTarget.value);
              setError("");
            }}
          />
        </label>
        <label class="flex min-w-32 flex-1 flex-col gap-1.5">
          <span class={fieldLabel}>Type</span>
          <Select
            label="Type"
            class="h-7 w-full"
            value={choice()?.key ?? ""}
            options={choices().map((item) => ({ value: item.key, label: item.label }))}
            onChange={setChoiceKey}
          />
        </label>
      </div>
      <p class="m-0 flex items-center gap-1.5 text-xs text-surface-muted">
        <Show when={choice()}>{(item) => <Icon icon={item().icon} size={12} />}</Show>
        {choice()?.label}
        <Show when={choice() && hasOptions(choice()!.type)}>
          {" · add options after creating it"}
        </Show>
      </p>
      <Show when={error()}>
        <p class={cn(alert("danger"), "m-0")} role="alert">
          {error()}
        </p>
      </Show>
      <div class="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => props.onCancel()}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="primary" disabled={!name().trim()}>
          Create property
        </Button>
      </div>
    </form>
  );
}
