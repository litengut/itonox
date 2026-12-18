/** @jsxImportSource @solidjs/web */
import {
  Select as SelectRoot,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { Check, ChevronsUpDown } from "lucide";
import { For, Show } from "solid-js";
import { cn } from "./cn";
import { Icon, type IconNode } from "./Icon";
import { popupItem, popupSurface } from "./styles";

export type SelectOption = {
  value: string;
  label: string;
  /** Optional icon before the label, in the list and the trigger. */
  icon?: IconNode;
  /** A second line in the list only. */
  detail?: string;
  disabled?: boolean;
};

/** The closed select: a soft field with the value and a ↕ chevron. */
export const selectTrigger =
  "box-border inline-flex h-8 min-w-0 cursor-default items-center justify-between gap-2 rounded-sm bg-field px-2.5 text-left text-[13px] text-inherit outline-none inset-ring inset-ring-transparent transition-[background-color,box-shadow] duration-120 hover:bg-field-hover focus-visible:inset-ring-accent focus-visible:ring-3 focus-visible:ring-accent-soft data-open:inset-ring-accent data-open:ring-3 data-open:ring-accent-soft data-disabled:opacity-50 data-placeholder:text-fg-faint";

/**
 * A Zen dropdown in place of a native `<select>`: a soft field that opens the
 * frosted popup list, with the chosen item checked and placed over the trigger
 * like a macOS menu.
 */
export function Select(props: {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  /** Accessible name when there is no visible label. */
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  class?: string;
  /**
   * Runs once the list has finished closing and focus is back on the
   * trigger. Use it to hand focus elsewhere, such as back to an editor.
   */
  onClosed?: () => void;
}) {
  const selected = () => props.options.find((o) => o.value === props.value);
  return (
    <SelectRoot
      items={props.options.map(({ value, label, disabled }) => ({ value, label, disabled }))}
      value={props.value}
      onValueChange={(value: unknown) => {
        if (typeof value === "string") props.onChange(value);
      }}
      placeholder={props.placeholder}
      disabled={props.disabled}
      onOpenChangeComplete={(open: boolean) => {
        if (!open) props.onClosed?.();
      }}
    >
      <SelectTrigger aria-label={props.label} class={cn(selectTrigger, props.class)}>
        <span class="flex min-w-0 items-center gap-2">
          <Show when={selected()?.icon}>
            {(icon) => <Icon icon={icon()} size={14} class="text-surface-muted" />}
          </Show>
          <span class="truncate">
            <SelectValue />
          </span>
        </span>
        <Icon icon={ChevronsUpDown} size={13} class="opacity-55" />
      </SelectTrigger>
      <SelectContent
        alignItemWithTrigger
        sideOffset={6}
        class={cn(popupSurface, "min-w-(--anchor-width)")}
      >
        <For each={props.options}>
          {(option) => (
            <SelectItem
              value={option.value}
              label={option.label}
              disabled={option.disabled}
              class={cn(popupItem, option.detail && "py-1.5")}
            >
              <Show when={option.icon}>
                {(icon) => <Icon icon={icon()} size={14} />}
              </Show>
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="truncate">{option.label}</span>
                <Show when={option.detail}>
                  <span class="truncate text-[11px] opacity-70">{option.detail}</span>
                </Show>
              </span>
              <SelectItemIndicator class="ml-2">
                <Icon icon={Check} size={14} />
              </SelectItemIndicator>
            </SelectItem>
          )}
        </For>
      </SelectContent>
    </SelectRoot>
  );
}
