/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { ChevronRight, Plus, SlidersHorizontal, Tags } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "../app/context";
import { tagIcons } from "../sidebarModel";
import { Button } from "../ui/Button";
import { cn } from "../ui/cn";
import { Icon } from "../ui/Icon";
import { alert, fieldInput, fieldLabel, tagIcon } from "../ui/styles";
import { readProperty } from "./model";
import { PropertyEditor } from "./PropertySettingsEditor";
import {
  creatableTypes,
  describeType,
  hasOptions,
  matchesQuery,
  scalarTypes,
  sortDefinitions,
  typeHint,
  typeIcon,
  typeLabel,
} from "./propertySettingsModel";
import type { PropertyDefinition, PropertyType, ScalarType } from "./types";

const badge =
  "rounded-full bg-field-hover px-[7px] py-px text-[11px] whitespace-nowrap text-surface-muted";
const rowButton =
  "group/row flex w-full cursor-default items-center gap-2.5 rounded-sm bg-transparent px-2.5 py-[7px] text-start hover:bg-field-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
const chevron =
  "flex-none text-surface-muted transition-[rotate] duration-160 ease-out group-aria-expanded/row:rotate-90";
const sectionHead = "m-0 px-2.5 pt-2 pb-1 text-xs font-semibold text-surface-muted";

/** Renders the existing tag manager (groups, parents, colors) for Tags. */
export type TagManagerSlot = (options: { query?: string }) => JSX.Element;

/**
 * Settings → Properties: the built-in Tags and automatic dates, then every
 * custom property with its type, options and display settings. Tags keeps
 * its own manager (groups, parents, OneNote) inside its row.
 */
export function PropertySettings(props: {
  /** Inside the Library drawer: no card or heading; the drawer filters through `query`. */
  embedded?: boolean;
  query?: string;
  tags: TagManagerSlot;
}) {
  const app = useApp();
  const [open, setOpen] = createSignal<string | null>(null);
  const [creating, setCreating] = createSignal(false);
  const query = () => props.query?.trim() ?? "";
  const filtering = () => query().length > 0;

  const defs = createMemo(() => sortDefinitions(app.propertyDefinitions()));
  const counts = createMemo(() => {
    const counts = new Map<string, number>();
    const notes = app.notes();
    for (const def of defs()) {
      if (def.id === "tags") continue;
      let count = 0;
      for (const note of notes) if (!isEmpty(readProperty(note, def))) count++;
      counts.set(def.id, count);
    }
    return counts;
  });
  // Tags stays listed while filtering: the query also filters the tags inside.
  const visible = createMemo(() =>
    defs().filter((def) => def.id === "tags" || matchesQuery(def, query())),
  );
  const builtIns = () => visible().filter((def) => def.builtIn);
  const custom = () => visible().filter((def) => !def.builtIn);

  const isOpen = (id: string) => open() === id || (id === "tags" && filtering());
  const toggle = (id: string) => setOpen(open() === id ? null : id);

  const row = (def: () => PropertyDefinition) => (
    <PropertyRow
      def={def()}
      count={counts().get(def().id)}
      expanded={isOpen(def().id)}
      onToggle={() => toggle(def().id)}
    >
      <Show when={def().id === "tags"} fallback={<PropertyEditor def={def()} />}>
        <div class="flex flex-col gap-2 px-1 pt-1 pb-2">
          <PropertyEditor def={def()} />
          {props.tags({ query: props.query })}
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

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

function noteCount(count: number) {
  return `${count} ${count === 1 ? "note" : "notes"}`;
}

/** One property: a summary row that opens its editor. */
function PropertyRow(props: {
  def: PropertyDefinition;
  count?: number;
  expanded: boolean;
  onToggle: () => void;
  children: JSX.Element;
}) {
  const def = () => props.def;
  const icon = () =>
    def().id === "tags" ? Tags : def().icon ? tagIcons[def().icon!] : typeIcon[def().type];
  return (
    <li class="rounded-sm data-open:bg-field" data-open={props.expanded ? "" : undefined}>
      <button
        type="button"
        class={rowButton}
        aria-expanded={props.expanded ? "true" : "false"}
        onClick={() => props.onToggle()}
      >
        <span class={cn(tagIcon, "bg-field-hover text-surface-muted")}>
          <Icon icon={icon()} size={11} />
        </span>
        <span class="min-w-0 truncate text-[13px]">{def().name}</span>
        <span class="me-auto flex flex-wrap gap-1">
          <span class={badge}>{describeType(def().type, def().itemType)}</span>
          <Show when={hasOptions(def().type) && def().id !== "tags"}>
            <span class={badge}>
              {def().options?.length ?? 0}{" "}
              {def().options?.length === 1 ? "option" : "options"}
            </span>
          </Show>
          <Show when={def().showOnCard}>
            <span class={badge}>On cards</span>
          </Show>
          <Show when={def().folder}>
            <span class={badge}>Folders</span>
          </Show>
        </span>
        <Show when={props.count !== undefined}>
          <span class="flex-none text-xs text-surface-muted tabular-nums">
            {noteCount(props.count!)}
          </span>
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
  onCreated: (def: PropertyDefinition) => void;
}) {
  const app = useApp();
  const [name, setName] = createSignal("");
  const [type, setType] = createSignal<PropertyType>("text");
  const [itemType, setItemType] = createSignal<ScalarType>("text");
  const [error, setError] = createSignal("");

  function create() {
    const value = name().trim();
    if (!value) return;
    const def = app.createProperty(
      value,
      type(),
      type() === "array" ? itemType() : undefined,
    );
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
          <select
            class={cn(fieldInput, "bg-surface-2")}
            value={type()}
            onChange={(event) => setType(event.currentTarget.value as PropertyType)}
          >
            <For each={creatableTypes}>
              {(item) => <option value={item}>{typeLabel[item]}</option>}
            </For>
          </select>
        </label>
        <Show when={type() === "array"}>
          <label class="flex min-w-32 flex-1 flex-col gap-1.5">
            <span class={fieldLabel}>Items</span>
            <select
              class={cn(fieldInput, "bg-surface-2")}
              value={itemType()}
              onChange={(event) => setItemType(event.currentTarget.value as ScalarType)}
            >
              <For each={scalarTypes}>
                {(item) => <option value={item}>{typeLabel[item]}</option>}
              </For>
            </select>
          </label>
        </Show>
      </div>
      <p class="m-0 flex items-center gap-1.5 text-xs text-surface-muted">
        <Icon icon={typeIcon[type()]} size={12} />
        {type() === "array" ? describeType("array", itemType()) : typeHint[type()]}
        <Show when={hasOptions(type())}>{" · add options after creating it"}</Show>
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
