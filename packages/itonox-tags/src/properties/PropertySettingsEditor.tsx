/** @jsxImportSource @solidjs/web */
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { ArrowDown, ArrowUp, Lock, Plus, Trash2, X } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { iconPalette, tagIcons, type TagIcon } from "@itonox/tags/sidebarModel";
import { Button } from "@itonox/ui/Button";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { alert, fieldInput, switchRoot, switchThumb } from "@itonox/ui/styles";
import {
  OptionAppearance,
  OptionSwatch,
  optionRow,
  rowHint,
  rowTitle,
  ShowNotesButton,
  UsageCount,
  useShowNotes,
} from "./OptionControls";
import { optionFilter, optionInUse, optionUsageCounts } from "./optionUsage";
import {
  choiceKey,
  compatibleTypes,
  describeType,
  optionsForValues,
  parseChoiceKey,
  typeIcon,
} from "./propertySettingsModel";
import { isSelectType, isTagsDefinition } from "./edit";
import { isDerivedProperty } from "./model";
import type { PropertyDefinition, PropertyOption } from "./types";

/**
 * The editor inside an expanded property row. Every change saves right away
 * through `app.saveProperty`; a rejected save shows why under the editor.
 */
export function PropertyEditor(props: {
  def: PropertyDefinition;
  /**
   * Shows notes for an All notes filter, such as an option's. Defaults to
   * filtering and closing the open note; pass one to also close the Library.
   */
  onShowNotes?: (filter: string) => void;
}) {
  const app = useApp();
  const [error, setError] = createSignal("");
  const def = () => props.def;
  // Derived properties are registered at runtime and never saved, so none of
  // their settings can change here.
  const derived = () => isDerivedProperty(def());
  const locked = () => !!def().builtIn || derived();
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
            {derived()
              ? `${def().name} is ${
                  def().source === "virtual" ? "provided" : "computed"
                } by the app. It can't be edited, renamed, converted or deleted.`
              : automatic()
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

      <Show when={!derived()}>
        <IconRow
          value={def().icon}
          fallback={typeIcon[def().type]}
          onPick={(icon) => save({ icon }, "Couldn't change the icon.")}
        />
      </Show>

      <Show when={isSelectType(def().type) && !isTagsDefinition(def())}>
        <OptionsEditor
          def={def()}
          readOnly={locked()}
          onError={setError}
          onShowNotes={props.onShowNotes}
        />
      </Show>

      <Show when={!derived()}>
        <SwitchRow
          label="Show on note cards"
          hint={`Show ${def().name} on cards in the All notes view.`}
          checked={!!def().showOnCard}
          onChange={(showOnCard) => save({ showOnCard }, "Couldn't change this setting.")}
        />
      </Show>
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
      options: isSelectType(target.type)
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

/**
 * Options of a select or multi-select: color, icon, name, order and how many
 * notes use each. Built-in (derived) selects list their options read-only.
 */
function OptionsEditor(props: {
  def: PropertyDefinition;
  readOnly: boolean;
  onError: (message: string) => void;
  onShowNotes?: (filter: string) => void;
}) {
  const app = useApp();
  const options = () => props.def.options ?? [];
  const counts = createMemo(() => optionUsageCounts(props.def, app.notes()));
  const count = (option: PropertyOption) => counts().get(option.id) ?? 0;
  const showNotes = useShowNotes(() => props.onShowNotes);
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
  function remove(option: PropertyOption) {
    // Checked here so the reason names the notes; the store refuses too.
    const blocked = optionInUse(option.name, count(option));
    if (blocked) return props.onError(blocked);
    saveOptions(
      options().filter((item) => item.id !== option.id),
      `“${option.name}” is still used by notes. Remove it from those notes first.`,
    );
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
          Find notes with an option by querying{" "}
          <code class="font-mono text-[0.92em]">{props.def.key}:name</code>.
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
              count={count(option())}
              readOnly={props.readOnly}
              first={index() === 0}
              last={index() === options().length - 1}
              onShowNotes={() => showNotes(optionFilter(props.def, option()))}
              onRename={(name) =>
                update(option().id, { name }, `Couldn't rename the option to “${name}”.`)
              }
              onColor={(color) =>
                update(option().id, { color }, "Couldn't change the color.")
              }
              onIcon={(icon) => update(option().id, { icon }, "Couldn't change the icon.")}
              onMove={(by) => move(index(), by)}
              onDelete={() => remove(option())}
            />
          )}
        </For>
        <Show when={!options().length}>
          <li class="px-1 py-1.5 text-xs text-surface-muted">No options yet.</li>
        </Show>
      </ul>
      <Show when={!props.readOnly}>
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
      </Show>
    </div>
  );
}

function OptionRow(props: {
  option: PropertyOption;
  count: number;
  readOnly: boolean;
  first: boolean;
  last: boolean;
  onShowNotes: () => void;
  onRename: (name: string) => boolean;
  onColor: (color: PropertyOption["color"]) => void;
  onIcon: (icon: TagIcon | undefined) => void;
  onMove: (by: number) => void;
  onDelete: () => void;
}) {
  const reveal =
    "flex gap-0.5 opacity-0 group-focus-within/option:opacity-100 group-hover/option:opacity-100";
  return (
    <li class="group/option flex items-center gap-1.5 rounded-sm px-1 py-0.5 hover:bg-field-hover focus-within:bg-field-hover">
      <Show
        when={!props.readOnly}
        fallback={
          <>
            <OptionSwatch
              color={props.option.color}
              icon={props.option.icon}
              class="size-[22px] rounded-[6px]"
            />
            <span class="min-w-0 flex-1 truncate px-2 text-[13px]">{props.option.name}</span>
          </>
        }
      >
        <OptionAppearance
          name={props.option.name}
          color={props.option.color}
          icon={props.option.icon}
          onColor={props.onColor}
          onIcon={props.onIcon}
        />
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
      </Show>
      <UsageCount count={props.count} />
      <div class={reveal}>
        <ShowNotesButton
          name={props.option.name}
          count={props.count}
          onClick={props.onShowNotes}
        />
        <Show when={!props.readOnly}>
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
            title={props.count ? "In use: remove it from its notes first" : "Delete option"}
            onClick={() => props.onDelete()}
          >
            <Icon icon={X} size={12} />
          </Button>
        </Show>
      </div>
    </li>
  );
}
