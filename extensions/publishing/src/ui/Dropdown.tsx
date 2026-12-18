/** @jsxImportSource @solidjs/web */
import { For } from "solid-js";
import { Check, ChevronsUpDown } from "lucide";
import { Icon } from "@itonox/ui/Icon";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@itonox/ui/Menu";

export type Option = { value: string; label: string };

/** A styled dropdown built on the app's menu, in place of a native <select>. */
export function Dropdown(props: {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  label: string;
  class?: string;
}) {
  const current = () =>
    props.options.find((o) => o.value === props.value)?.label ?? props.value;
  return (
    <Menu>
      <MenuTrigger
        type="button"
        aria-label={props.label}
        class={"publish-dropdown " + (props.class ?? "")}
      >
        <span>{current()}</span>
        <Icon icon={ChevronsUpDown} size={13} />
      </MenuTrigger>
      <MenuContent align="start" sideOffset={6}>
        <For each={props.options}>
          {(option) => (
            <MenuItem
              value={option.value}
              onSelect={() => props.onChange(option.value)}
            >
              <span class="flex-1">{option.label}</span>
              <span class={option.value === props.value ? "" : "invisible"}>
                <Icon icon={Check} size={14} />
              </span>
            </MenuItem>
          )}
        </For>
      </MenuContent>
    </Menu>
  );
}
