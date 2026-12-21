/** @jsxImportSource @solidjs/web */
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { Switch as SwitchRoot, SwitchThumb } from "@ui-sdk/solid/switch";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { cn } from "./cn";
import { Icon, type IconNode } from "./Icon";
import { segmented, segmentedIndicator, segmentedItem, switchRoot, switchThumb } from "./styles";

/** The Zen on/off switch. */
export function Switch(props: {
  checked: boolean;
  onChange: (on: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <SwitchRoot
      class={switchRoot}
      aria-label={props.label}
      checked={props.checked}
      disabled={props.disabled}
      onCheckedChange={props.onChange}
    >
      <SwitchThumb class={switchThumb} />
    </SwitchRoot>
  );
}

/** A title, an optional detail line, and a switch on the right; the whole row toggles. */
export function ToggleRow(props: {
  title: string;
  detail?: JSX.Element;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label class="flex cursor-default items-center justify-between gap-4">
      <span class="min-w-0">
        <span class="font-medium">{props.title}</span>
        <Show when={props.detail}>
          <span class="m-0 block text-[11px] text-surface-muted">{props.detail}</span>
        </Show>
      </span>
      <Switch checked={props.checked} disabled={props.disabled} onChange={props.onChange} />
    </label>
  );
}

export type SegmentOption = { value: string; label?: string; icon?: IconNode; title?: string };

/** The Zen segmented control with its sliding indicator. */
export function Segmented(props: {
  value: string;
  options: readonly SegmentOption[];
  onChange: (value: string) => void;
  label: string;
  class?: string;
}) {
  return (
    <SegmentedControl
      class={cn(segmented, props.class)}
      aria-label={props.label}
      value={props.value}
      onValueChange={(value: unknown) => {
        if (typeof value === "string" && value) props.onChange(value);
      }}
    >
      <SegmentedControlIndicator class={segmentedIndicator} />
      <For each={props.options}>
        {(option) => (
          <SegmentedControlItem
            class={cn(segmentedItem, !option.label && "px-2")}
            value={option.value}
            title={option.title}
            aria-label={option.label ? undefined : option.title}
          >
            <Show when={option.icon}>{(icon) => <Icon icon={icon()} size={12} />}</Show>
            {option.label}
          </SegmentedControlItem>
        )}
      </For>
    </SegmentedControl>
  );
}
