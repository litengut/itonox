/** @jsxImportSource @solidjs/web */
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { ArrowDown, ArrowUp, Ban, Lock, Plus, Trash2, X } from "lucide";
import { createSignal, For, Show } from "solid-js";
import { useApp } from "../app/context";
import {
  iconPalette,
  tagColorClass,
  tagForeground,
  tagIcons,
  type TagIcon,
} from "../sidebarModel";
import type { DataTagDisplay } from "../tags/dataTags";
import { ChoiceRow, showAsChoices } from "../tags/TagEditor";
import { TagColorPicker } from "../tags/TagMenu";
import { Button } from "../ui/Button";
import { cn } from "../ui/cn";
import { Icon } from "../ui/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/Popover";
import { alert, fieldInput, switchRoot, switchThumb, tagIcon } from "../ui/styles";
import {
  choiceKey,
  compatibleTypes,
  describeType,
  hasOptions,
  optionsForValues,
  parseChoiceKey,
  typeIcon,
} from "./propertySettingsModel";
import type { PropertyDefinition, PropertyOption } from "./types";

export const optionRow =
  "flex items-center justify-between gap-3 rounded-sm px-3 py-2.5 inset-ring inset-ring-border";
const rowTitle = "m-0 text-[13px] font-medium";
const rowHint = "mt-0.5 mb-0 block text-xs text-surface-muted";

const displayLabel: Record<DataTagDisplay, string> = {
  full: "name:value",
  value: "Value only",
  pair: "Name + value",
};

/**
 * The editor inside an expanded property row. Every change saves right away
 * through `app.saveProperty`; a rejected save shows why under the editor.
 */
export function PropertyEditor(props: { def: PropertyDefinition }) {
  const app = useApp();
  const [error, setError] = createSignal("");
  const def = () => props.def;
  const locked = () => !!def().builtIn;
  const automatic = () => def().type === "automatic";

  function save(patch: Partial<PropertyDefinition>, failure: string): boolean {
    const ok = app.saveProperty({ ...def(), ...patch });
    setError(ok ? "" : failure);
    return ok;
  }

  return (
    <div class="flex flex-col gap-3 px-2.5 pt-1.5 pb-3">
      <Show when={locked()}>
        <p class={cn(alert(), "m-0 text-surface-muted")}>
          <Icon icon={Lock} size={13} class="mt-px flex-none" />
          <span>
            {automatic()
              ? `${
                  def().name
                } is set automatically from each note's history. It can't be renamed, converted or deleted.`
              : `${def().name} is built in. It can't be renamed, converted or deleted.`}
          </span>
        </p>
      </Show>

      <Show when={!locked()}>
        <NameRow
          def={def()}
          onSave={(name) =>
            save(
              { name },
              `Couldn't rename to “${name}”. Names must be unique and can't use : & | ! ( ) " # ,`,
            )
          }
        />
        <TypeRow def={def()} onError={setError} />
      </Show>

      <IconRow
        value={def().icon}
        fallback={typeIcon[def().type]}
        onPick={(icon) => save({ icon }, "Couldn't change the icon.")}
      />

      <Show when={hasOptions(def().type) && !locked()}>
        <OptionsEditor def={def()} onError={setError} />
      </Show>

      <Show when={hasOptions(def().type) && !locked()}>
        <ChoiceRow
          label="Display"
          hint={`How ${def().key} values read on note cards and in the sidebar.`}
          choices={(["full", "value", "pair"] as const).map((value) => ({
            label: displayLabel[value],
            value,
          }))}
          value={def().display ?? "full"}
          onPick={(value) =>
            save(
              { display: value === "full" ? undefined : value },
              "Couldn't change the display.",
            )
          }
        />
        <ChoiceRow
          label="Show options as"
          hint="Choose whether each option groups notes into a folder in tree queries."
          choices={showAsChoices}
          value={def().folder}
          onPick={(folder) => save({ folder }, "Couldn't change Show as.")}
        />
      </Show>

      <SwitchRow
        label="Show on note cards"
        hint={`Show ${def().name} on cards in the All notes view.`}
        checked={!!def().showOnCard}
        onChange={(showOnCard) => save({ showOnCard }, "Couldn't change this setting.")}
      />
      <Show when={!locked() || def().id === "opened"}>
        <SwitchRow
          label="Hide when empty"
          hint="Leave the property out of a note's details when it has no value."
          checked={!!def().hideWhenEmpty}
          onChange={(hideWhenEmpty) =>
            save({ hideWhenEmpty }, "Couldn't change this setting.")
          }
        />
      </Show>

      <Show when={error()}>
        <p class={cn(alert("danger"), "m-0")} role="alert">
          {error()}
        </p>
      </Show>

      <Show when={!locked()}>
        <div class="flex">
          <Button
            size="sm"
            variant="ghost"
            class="ms-auto text-danger"
            onClick={() =>
              app.ask({
                title: `Delete ${def().name}?`,
                label: "",
                value: "",
                detail: `This removes the ${
                  def().name
                } property and its value from every note. This can't be undone.`,
                confirmLabel: "Delete",
                destructive: true,
                confirm: () => app.deleteProperty(def().id),
              })
            }
          >
            <Icon icon={Trash2} size={13} />
            Delete property…
          </Button>
        </div>
      </Show>
    </div>
  );
}

function NameRow(props: { def: PropertyDefinition; onSave: (name: string) => boolean }) {
  return (
    <label class={cn(optionRow, "flex-wrap")}>
      <span>
        <span class={rowTitle}>Name</span>
        <span class={rowHint}>
          Queries can also use <code class="font-mono text-[0.92em]">{props.def.key}</code>.
        </span>
      </span>
      <input
        class={cn(fieldInput, "w-56 max-w-full flex-none")}
        value={props.def.name}
        spellcheck={false}
        aria-label="Property name"
        onChange={(event) => {
          const input = event.currentTarget;
          const name = input.value.trim();
          if (!name || name === props.def.name || !props.onSave(name))
            input.value = props.def.name;
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            event.currentTarget.value = props.def.name;
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

/** Type, limited to conversions that keep values where they can. */
function TypeRow(props: { def: PropertyDefinition; onError: (message: string) => void }) {
  const app = useApp();
  const current = () => ({ type: props.def.type, itemType: props.def.itemType });
  const choices = () => compatibleTypes(props.def);

  function convert(select: HTMLSelectElement) {
    const target = parseChoiceKey(select.value);
    select.value = choiceKey(current()); // Stays until the store accepts.
    const ok = app.saveProperty({
      ...props.def,
      type: target.type,
      itemType: target.type === "array" ? target.itemType : undefined,
      options: hasOptions(target.type)
        ? optionsForValues(props.def, app.notes())
        : props.def.options,
    });
    props.onError(
      ok
        ? ""
        : `Couldn't convert ${props.def.name} to ${describeType(
            target.type,
            target.itemType,
          )}. Some notes have values that don't fit; edit those first.`,
    );
  }

  return (
    <label class={optionRow}>
      <span>
        <span class={rowTitle}>Type</span>
        <span class={rowHint}>
          Only types its values can convert to are listed. Existing values become options of
          a select.
        </span>
      </span>
      <select
        class={cn(fieldInput, "w-auto max-w-56 flex-none")}
        value={choiceKey(current())}
        disabled={choices().length < 2}
        aria-label="Property type"
        onChange={(event) => convert(event.currentTarget)}
      >
        <For each={choices()}>
          {(choice) => (
            <option value={choiceKey(choice)}>
              {describeType(choice.type, choice.itemType)}
            </option>
          )}
        </For>
      </select>
    </label>
  );
}

function IconRow(props: {
  value?: TagIcon;
  fallback: Parameters<typeof Icon>[0]["icon"];
  onPick: (icon: TagIcon | undefined) => void;
}) {
  return (
    <div class="flex flex-col gap-2 rounded-sm px-3 py-2.5 inset-ring inset-ring-border">
      <span>
        <span class={rowTitle}>Icon</span>
        <span class={rowHint}>Shown next to the property name.</span>
      </span>
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Property icon">
        <Button
          size="sm"
          variant={props.value ? "outline" : "secondary"}
          aria-pressed={props.value ? "false" : "true"}
          title="Use the type's icon"
          onClick={() => props.onPick(undefined)}
        >
          <Icon icon={props.fallback} size={14} />
          Default
        </Button>
        <For each={iconPalette}>
          {(name) => (
            <Button
              size="icon-sm"
              variant={props.value === name ? "secondary" : "outline"}
              aria-pressed={props.value === name ? "true" : "false"}
              aria-label={name}
              title={name}
              onClick={() => props.onPick(name)}
            >
              <Icon icon={tagIcons[name]} size={14} />
            </Button>
          )}
        </For>
      </div>
    </div>
  );
}

function SwitchRow(props: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label class={optionRow}>
      <span>
        <span class={rowTitle}>{props.label}</span>
        <span class={rowHint}>{props.hint}</span>
      </span>
      <Switch class={switchRoot} checked={props.checked} onCheckedChange={props.onChange}>
        <SwitchThumb class={switchThumb} />
      </Switch>
    </label>
  );
}

/** Options of a select or multi-select: name, color, icon, order. */
function OptionsEditor(props: {
  def: PropertyDefinition;
  onError: (message: string) => void;
}) {
  const app = useApp();
  const options = () => props.def.options ?? [];
  const [draft, setDraft] = createSignal("");

  function saveOptions(next: PropertyOption[], failure: string) {
    const ok = app.saveProperty({ ...props.def, options: next });
    props.onError(ok ? "" : failure);
    return ok;
  }
  function update(id: string, patch: Partial<PropertyOption>, failure: string) {
    return saveOptions(
      options().map((option) => (option.id === id ? { ...option, ...patch } : option)),
      failure,
    );
  }
  function move(index: number, by: number) {
    const next = [...options()];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    saveOptions(next, "Couldn't reorder the options.");
  }
  function add() {
    const name = draft().trim();
    if (!name) return;
    if (options().some((option) => option.name.toLowerCase() === name.toLowerCase())) {
      props.onError(`${props.def.name} already has an option named “${name}”.`);
      return;
    }
    const option = app.addPropertyOption(props.def.id, name);
    props.onError(option ? "" : `Couldn't add “${name}”.`);
    if (option) setDraft("");
  }

  return (
    <div class="flex flex-col gap-1 rounded-sm px-3 py-2.5 inset-ring inset-ring-border">
      <span class="mb-1">
        <span class={rowTitle}>Options</span>
        <span class={rowHint}>
          Each option also works as a{" "}
          <code class="font-mono text-[0.92em]">{props.def.key}:name</code> tag.
        </span>
      </span>
      <ul
        class="m-0 flex list-none flex-col gap-0.5 p-0"
        aria-label={`${props.def.name} options`}
      >
        <For each={options()} keyed={(option) => option.id}>
          {(option, index) => (
            <OptionRow
              option={option()}
              first={index() === 0}
              last={index() === options().length - 1}
              onRename={(name) =>
                update(option().id, { name }, `Couldn't rename the option to “${name}”.`)
              }
              onColor={(color) =>
                update(option().id, { color }, "Couldn't change the color.")
              }
              onIcon={(icon) => update(option().id, { icon }, "Couldn't change the icon.")}
              onMove={(by) => move(index(), by)}
              onDelete={() =>
                saveOptions(
                  options().filter((item) => item.id !== option().id),
                  `“${
                    option().name
                  }” is still used by notes. Remove it from those notes first.`,
                )
              }
            />
          )}
        </For>
        <Show when={!options().length}>
          <li class="px-1 py-1.5 text-xs text-surface-muted">No options yet.</li>
        </Show>
      </ul>
      <form
        class="mt-1 flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input
          class={fieldInput}
          value={draft()}
          placeholder="New option…"
          aria-label="New option name"
          spellcheck={false}
          onInput={(event) => setDraft(event.currentTarget.value)}
        />
        <Button type="submit" size="md" variant="outline" disabled={!draft().trim()}>
          <Icon icon={Plus} size={13} />
          Add
        </Button>
      </form>
    </div>
  );
}

function OptionRow(props: {
  option: PropertyOption;
  first: boolean;
  last: boolean;
  onRename: (name: string) => boolean;
  onColor: (color: PropertyOption["color"]) => void;
  onIcon: (icon: TagIcon | undefined) => void;
  onMove: (by: number) => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = createSignal(false);
  const color = () => props.option.color;
  return (
    <li class="group/option flex items-center gap-1.5 rounded-sm px-1 py-0.5 hover:bg-field-hover focus-within:bg-field-hover">
      <Popover open={open()} onOpenChange={setOpen}>
        <PopoverTrigger
          class={cn(
            tagIcon,
            "size-[22px] cursor-default rounded-[6px] p-0",
            color()
              ? [tagColorClass(color()!), tagForeground(color()!)]
              : "bg-field text-surface-muted inset-ring inset-ring-border",
          )}
          aria-label={`Color and icon of ${props.option.name}`}
          title="Color and icon"
        >
          <Icon icon={tagIcons[props.option.icon ?? "Tag"]} size={12} />
        </PopoverTrigger>
        <PopoverContent
          class="flex w-auto flex-col gap-2.5 p-2.5"
          side="bottom"
          align="start"
          sideOffset={6}
        >
          <TagColorPicker
            value={color() ?? "gray-500"}
            autoFocus
            onPick={(next) => props.onColor(next)}
          />
          <div
            class="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Option icon"
          >
            <For each={iconPalette}>
              {(name) => (
                <Button
                  size="icon-xs"
                  variant={(props.option.icon ?? "Tag") === name ? "secondary" : "ghost"}
                  aria-pressed={(props.option.icon ?? "Tag") === name ? "true" : "false"}
                  aria-label={name}
                  title={name}
                  onClick={() => props.onIcon(name === "Tag" ? undefined : name)}
                >
                  <Icon icon={tagIcons[name]} size={12} />
                </Button>
              )}
            </For>
            <Show when={color()}>
              <Button
                size="xs"
                variant="ghost"
                class="ms-auto"
                onClick={() => props.onColor(undefined)}
              >
                <Icon icon={Ban} size={11} />
                No color
              </Button>
            </Show>
          </div>
        </PopoverContent>
      </Popover>
      <input
        class={cn(fieldInput, "h-7 min-w-0 flex-1 bg-transparent hover:bg-field")}
        value={props.option.name}
        spellcheck={false}
        aria-label="Option name"
        onChange={(event) => {
          const input = event.currentTarget;
          const name = input.value.trim();
          if (!name || name === props.option.name || !props.onRename(name))
            input.value = props.option.name;
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            event.currentTarget.value = props.option.name;
            event.currentTarget.blur();
          }
        }}
      />
      <div class="flex gap-0.5 opacity-0 group-focus-within/option:opacity-100 group-hover/option:opacity-100">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Move ${props.option.name} up`}
          title="Move up"
          disabled={props.first}
          onClick={() => props.onMove(-1)}
        >
          <Icon icon={ArrowUp} size={12} />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Move ${props.option.name} down`}
          title="Move down"
          disabled={props.last}
          onClick={() => props.onMove(1)}
        >
          <Icon icon={ArrowDown} size={12} />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Delete ${props.option.name}`}
          title="Delete option"
          onClick={() => props.onDelete()}
        >
          <Icon icon={X} size={12} />
        </Button>
      </div>
    </li>
  );
}
