/** @jsxImportSource @solidjs/web */
import { Ban } from "lucide";
import { createSignal, For, Show } from "solid-js";
import {
  iconPalette,
  tagColorClass,
  tagForeground,
  tagIcons,
  type TagColor,
  type TagIcon,
} from "@nox/property-types/look";
import { TagColorPicker } from "@nox/properties/ui/TagMenu";
import { Button } from "@nox/ui/Button";
import { cn } from "@nox/ui/cn";
import { Icon } from "@nox/ui/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "@nox/ui/Popover";
import { fieldInput, tagIcon } from "@nox/ui/styles";
import { noteCountLabel } from "./optionUsage";
import { useServices } from "@nox/core/extensions";

/**
 * Pieces shared by the tag manager and the select / multi-select option
 * editor, so both list their choices the same way.
 */

export const optionRow =
  "flex items-center justify-between gap-3 rounded-sm px-3 py-2.5 inset-ring inset-ring-border";
export const rowTitle = "m-0 text-[13px] font-medium";
export const rowHint = "mt-0.5 mb-0 block text-xs text-surface-muted";
/** Summary rows that expand into an editor (a tag, a property). */
export const badge =
  "rounded-full bg-field-hover px-[7px] py-px text-[11px] whitespace-nowrap text-surface-muted";
export const rowButton =
  "group/row flex w-full cursor-default items-center gap-2.5 rounded-sm bg-transparent px-2.5 py-[7px] text-start hover:bg-field-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
export const chevron =
  "flex-none text-surface-muted transition-[rotate] duration-160 ease-out group-aria-expanded/row:rotate-90";

/**
 * Shows notes matching an All notes filter. Without a handler from the
 * parent it filters and closes the open note; the parent's handler can also
 * close whatever surface the settings sit in (the Library).
 */
export function useShowNotes(handler: () => ((filter: string) => void) | undefined) {
  const { overview, spaces } = useServices();
  return (filter: string) => {
    const custom = handler();
    if (custom) return custom(filter);
    overview.setFilter(filter);
    spaces.open(null);
  };
}

const swatchClass = (color: TagColor | undefined) =>
  color
    ? [tagColorClass(color), tagForeground(color)]
    : "bg-field text-surface-muted inset-ring inset-ring-border";

/** A choice's color and icon. Uncolored options get a neutral outline. */
export function OptionSwatch(props: { color?: TagColor; icon?: TagIcon; class?: string }) {
  return (
    <span class={cn(tagIcon, swatchClass(props.color), props.class)} aria-hidden="true">
      <Icon icon={tagIcons[props.icon ?? "Tag"]} size={12} />
    </span>
  );
}

/** “3 notes”, right-aligned in a choice row. */
export function UsageCount(props: { count: number }) {
  return (
    <span class="flex-none text-xs text-surface-muted tabular-nums">
      {noteCountLabel(props.count)}
    </span>
  );
}

/**
 * A name field that commits on blur or Enter and reverts on Escape, or when
 * `onCommit` refuses the new name.
 */
export function RenameInput(props: {
  value: string;
  class?: string;
  label: string;
  onCommit: (name: string) => boolean;
}) {
  return (
    <input
      class={cn(fieldInput, props.class)}
      value={props.value}
      spellcheck={false}
      aria-label={props.label}
      onChange={(event) => {
        const input = event.currentTarget;
        const name = input.value.trim();
        if (!name || name === props.value || !props.onCommit(name)) input.value = props.value;
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.currentTarget.value = props.value;
        }
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
    />
  );
}

/** A swatch that opens a color and icon picker for an option. */
export function OptionAppearance(props: {
  name: string;
  color?: TagColor;
  icon?: TagIcon;
  onColor: (color: TagColor | undefined) => void;
  onIcon: (icon: TagIcon | undefined) => void;
}) {
  const [open, setOpen] = createSignal(false);
  const current = () => props.icon ?? "Tag";
  return (
    <Popover open={open()} onOpenChange={setOpen}>
      <PopoverTrigger
        class={cn(tagIcon, "size-[22px] cursor-default rounded-[6px] p-0", swatchClass(props.color))}
        aria-label={`Color and icon of ${props.name}`}
        title="Color and icon"
      >
        <Icon icon={tagIcons[current()]} size={12} />
      </PopoverTrigger>
      <PopoverContent
        class="flex w-auto flex-col gap-2.5 p-2.5"
        side="bottom"
        align="start"
        sideOffset={6}
      >
        <TagColorPicker
          value={props.color ?? "gray-500"}
          autoFocus
          onPick={(next) => props.onColor(next)}
        />
        <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Option icon">
          <For each={iconPalette}>
            {(name) => (
              <Button
                size="icon-xs"
                variant={current() === name ? "secondary" : "ghost"}
                aria-pressed={current() === name ? "true" : "false"}
                aria-label={name}
                title={name}
                onClick={() => props.onIcon(name === "Tag" ? undefined : name)}
              >
                <Icon icon={tagIcons[name]} size={12} />
              </Button>
            )}
          </For>
          <Show when={props.color}>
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
  );
}
