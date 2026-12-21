/** @jsxImportSource @solidjs/web */
import { Radio, RadioGroup } from "@ui-sdk/solid/radio";
import { For, Show } from "solid-js";
import { cn } from "./cn";
import { Icon, type IconNode } from "./Icon";

export type OptionCard = {
  value: string;
  label: string;
  detail?: string;
  icon?: IconNode;
  disabled?: boolean;
};

/** One selectable tile; the checked one takes an accent ring and tint. */
export const optionCard =
  "group/card grid cursor-default grid-cols-[auto_1fr] items-center gap-x-2 gap-y-0.5 rounded-md bg-surface p-2.5 text-left inset-ring inset-ring-border transition-[background-color,box-shadow] duration-120 hover:bg-field has-data-checked:bg-accent-soft has-data-checked:inset-ring-2 has-data-checked:inset-ring-accent has-data-disabled:opacity-50 has-focus-visible:ring-3 has-focus-visible:ring-accent-soft has-focus-visible:inset-ring-accent";

/**
 * Choose one of a few options shown as tiles with an icon, a title and a
 * short description (a radio group). Use it in place of a `<select>` when
 * there are 2–6 options and each needs explaining.
 */
export function OptionCards(props: {
  value: string;
  options: readonly OptionCard[];
  onChange: (value: string) => void;
  label: string;
  /** Tiles per row; defaults to 2. */
  columns?: number;
  class?: string;
}) {
  return (
    <RadioGroup
      aria-label={props.label}
      value={props.value}
      onValueChange={(value: unknown) => {
        if (typeof value === "string") props.onChange(value);
      }}
      class={cn("grid gap-2", props.class)}
      style={{ "grid-template-columns": `repeat(${props.columns ?? 2}, minmax(0, 1fr))` }}
    >
      <For each={props.options}>
        {(option) => (
          <label class={optionCard}>
            <Radio value={option.value} disabled={option.disabled} class="sr-only" />
            <Show when={option.icon} fallback={<span />}>
              {(icon) => (
                <Icon
                  icon={icon()}
                  size={16}
                  class="text-surface-muted group-has-data-checked/card:text-accent"
                />
              )}
            </Show>
            <span class="text-[13px] font-semibold">{option.label}</span>
            <Show when={option.detail}>
              <span class="col-span-2 text-xs leading-[1.4] text-surface-muted">
                {option.detail}
              </span>
            </Show>
          </label>
        )}
      </For>
    </RadioGroup>
  );
}
