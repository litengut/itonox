/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { Icon, type IconNode } from "./Icon";

/**
 * The leading icon of a menu row. Every row in a menu gets one (an icon, a
 * color dot or a swatch) in a fixed-width slot, so the labels line up the way
 * they do in the command palette.
 */
export function MenuIcon(props: { icon?: IconNode; children?: JSX.Element }) {
  return (
    <span
      class="-ms-0.5 inline-grid size-4 flex-none place-items-center opacity-75 group-data-highlighted/item:opacity-100 group-data-open/item:opacity-100"
      aria-hidden="true"
    >
      {props.icon ? <Icon icon={props.icon} size={15} /> : props.children}
    </span>
  );
}
