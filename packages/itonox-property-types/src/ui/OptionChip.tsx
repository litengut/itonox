/** @jsxImportSource @solidjs/web */
import { X } from "lucide";
import { Show } from "solid-js";
import type { PropertyOption } from "@itonox/core/properties";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { readLook, shownLook, tagColorClass, tagForeground, tagIcons } from "../look";

/** An option as a colored tag, with its look's icon when it has one. */
export function OptionChip(props: {
  option: Pick<PropertyOption, "name" | "look">;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const color = () => shownLook(props.option).color;
  const icon = () => readLook(props.option).icon;
  return (
    <span class={cn("property-chip", tagColorClass(color()), tagForeground(color()))}>
      <Show when={icon()}>{(name) => <Icon icon={tagIcons[name()]} size={11} />}</Show>
      <span class="property-chip-label">{props.option.name}</span>
      <Show when={props.onRemove}>
        <button
          type="button"
          class="property-chip-remove"
          aria-label={props.removeLabel ?? `Remove ${props.option.name}`}
          onClick={() => props.onRemove?.()}
        >
          <Icon icon={X} size={10} strokeWidth={2.5} />
        </button>
      </Show>
    </span>
  );
}
