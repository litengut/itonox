/** @jsxImportSource @solidjs/web */
import { ArrowDown, ArrowUp, Lock, Plus, Search, Trash2, X } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import {
  hasOptions,
  optionsOf,
  type Property,
  type PropertyOption,
} from "@nox/core/properties";
import {
  iconPalette,
  lookValue,
  readLook,
  tagIcons,
  type TagColor,
  type TagIcon,
} from "@nox/property-types/look";
import { Button } from "@nox/ui/Button";
import { cn } from "@nox/ui/cn";
import { ToggleRow } from "@nox/ui/Controls";
import { Icon } from "@nox/ui/Icon";
import { Select } from "@nox/ui/Select";
import { alert, fieldInput } from "@nox/ui/styles";
import {
  OptionAppearance,
  OptionSwatch,
  optionRow,
  RenameInput,
  rowHint,
  rowTitle,
  UsageCount,
  useShowNotes,
} from "./OptionControls";
import { noteCountLabel, optionFilter, optionUsageCounts } from "./optionUsage";
import {
  choiceOf,
  compatibleChoices,
  optionsForValues,
} from "./propertySettingsModel";
import { useServices } from "@nox/core/extensions";

/**
 * The editor inside an expanded property row. Every change saves right away
 * through `services.propertyActions.saveProperty`; a rejected save shows why under the editor.
 */
export function PropertyEditor(props: {
  def: Property;
  /**
   * Shows notes for an All notes filter, such as an option's. Defaults to
   * filtering and closing the open note; pass one to also close the Library.
   */
  onShowNotes?: (filter: string) => void;
}) {
  const services = useServices();
  const [error, setError] = createSignal("");
  const def = () => props.def;
  // Derived properties are computed by their owner and never saved, so none
  // of their settings can change here.
  const derived = () => !!services.properties.get(def().id)?.read;
  const locked = () => def().owner !== "user" || derived();
  const readonly = () => def().access === "readonly";

  function save(patch: Partial<Property>, failure: string): boolean {
    const ok = services.propertyActions.saveProperty({ ...def(), ...patch });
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
              ? `${def().name} is computed by the app. It can't be edited, renamed, converted or deleted.`
              : readonly()
              ? `${def().name} is set by the app. It can't be renamed, converted or deleted.`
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
          fallback={choiceOf(services.properties, def().type).icon}
          onPick={(icon) => save({ icon }, "Couldn't change the icon.")}
        />
      </Show>

      <Show when={hasOptions(def().type) && def().id !== "tags"}>
        <OptionsEditor
          def={def()}
          readOnly={locked()}
          onError={setError}
          onShowNotes={props.onShowNotes}
        />
      </Show>

      <Show when={!derived()}>
        <ToggleRow
          title="Show on note cards"
          detail={`Show ${def().name} on cards in the All notes view.`}
          checked={!!def().showOnCard}
          onChange={(showOnCard) => save({ showOnCard }, "Couldn't change this setting.")}
        />
      </Show>
      <Show when={!locked() || derived() || readonly()}>
        <ToggleRow
          title="Hide when empty"
          detail="Leave the property out of a note's details when it has no value."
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
              services.ui.ask({
                title: `Delete ${def().name}?`,
                label: "",
                value: "",
                detail: `This removes the ${
                  def().name
                } property and its value from every note. This can't be undone.`,
                confirmLabel: "Delete",
                destructive: true,
                confirm: () => services.propertyActions.deleteProperty(def().id),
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

function NameRow(props: { def: Property; onSave: (name: string) => boolean }) {
  return (
    <label class={cn(optionRow, "flex-wrap")}>
      <span>
        <span class={rowTitle}>Name</span>
        <span class={rowHint}>
          Queries can also use <code class="font-mono text-[0.92em]">{props.def.key}</code>.
        </span>
      </span>
      <RenameInput
        class="w-56 max-w-full flex-none"
        value={props.def.name}
        label="Property name"
        onCommit={props.onSave}
      />
    </label>
  );
}

/** Type, limited to conversions that keep values where they can. */
function TypeRow(props: { def: Property; onError: (message: string) => void }) {
  const services = useServices();
  const current = () => choiceOf(services.properties, props.def.type);
  const choices = () => compatibleChoices(services.properties, props.def);

  function convert(key: string) {
    const target = choices().find((choice) => choice.key === key);
    if (!target) return;
    const type = hasOptions(target.type)
      ? services.properties.parseType({
          ...target.type,
          options: optionsForValues(services.properties, props.def, services.notes.all()),
        })
      : target.type;
    const ok = !!type && services.propertyActions.saveProperty({ ...props.def, type });
    props.onError(
      ok
        ? ""
        : `Couldn't convert ${props.def.name} to ${target.label}. Some notes have values that don't fit; edit those first.`,
    );
  }

  return (
    <label class={optionRow}>
      <span>
        <span class={rowTitle}>Type</span>
        <span class={rowHint}>
          Values convert through their text; existing values become options of a select.
        </span>
      </span>
      <Select
        label="Property type"
        class="h-7 w-auto max-w-56 flex-none"
        value={current().key}
        disabled={choices().length < 2}
        options={choices().map((choice) => ({ value: choice.key, label: choice.label }))}
        onChange={convert}
      />
    </label>
  );
}

function IconRow(props: {
  value?: string;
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

/**
 * Options of a select or multi-select: color, icon, name, order and how many
 * notes use each. Built-in (derived) selects list their options read-only.
 */
function OptionsEditor(props: {
  def: Property;
  readOnly: boolean;
  onError: (message: string) => void;
  onShowNotes?: (filter: string) => void;
}) {
  const services = useServices();
  const options = () => optionsOf(props.def.type);
  const counts = createMemo(() => optionUsageCounts(services.properties, props.def, services.notes.all()));
  const count = (option: PropertyOption) => counts().get(option.id) ?? 0;
  const showNotes = useShowNotes(() => props.onShowNotes);
  const [draft, setDraft] = createSignal("");

  function saveOptions(next: PropertyOption[], failure: string) {
    const type = services.properties.parseType({ ...props.def.type, options: next });
    const ok = !!type && services.propertyActions.saveProperty({ ...props.def, type });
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
    const used = count(option);
    if (used)
      return props.onError(
        `“${option.name}” is still used by ${noteCountLabel(
          used,
        )}. Remove it from those notes first; Show notes lists them.`,
      );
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
    const option = services.propertyActions.addPropertyOption(props.def.id, name);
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
                update(
                  option().id,
                  { look: lookValue({ ...readLook(option()), color }) },
                  "Couldn't change the color.",
                )
              }
              onIcon={(icon) =>
                update(
                  option().id,
                  { look: lookValue({ ...readLook(option()), icon }) },
                  "Couldn't change the icon.",
                )
              }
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
  onColor: (color: TagColor | undefined) => void;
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
              color={readLook(props.option).color}
              icon={readLook(props.option).icon}
              class="size-[22px] rounded-[6px]"
            />
            <span class="min-w-0 flex-1 truncate px-2 text-[13px]">{props.option.name}</span>
          </>
        }
      >
        <OptionAppearance
          name={props.option.name}
          color={readLook(props.option).color}
          icon={readLook(props.option).icon}
          onColor={props.onColor}
          onIcon={props.onIcon}
        />
        <RenameInput
          class="h-7 min-w-0 flex-1 bg-transparent hover:bg-field"
          value={props.option.name}
          label="Option name"
          onCommit={props.onRename}
        />
      </Show>
      <UsageCount count={props.count} />
      <div class={reveal}>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Show notes with ${props.option.name}`}
          title={props.count ? "Show notes" : "No notes use this yet"}
          disabled={!props.count}
          onClick={() => props.onShowNotes()}
        >
          <Icon icon={Search} size={12} />
        </Button>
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
