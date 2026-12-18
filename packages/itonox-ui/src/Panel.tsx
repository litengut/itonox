/** @jsxImportSource @solidjs/web */
import { Dynamic, type JSX } from "@solidjs/web";
import { omit } from "solid-js";
import { cn } from "./cn";

type PanelTag = "div" | "section" | "header" | "footer" | "nav";

/**
 * One piece of UI sitting on the window's wallpaper, such as the sidebar's
 * top and bottom bars or a space's card: a see-through darker tint
 * (`--panel`, `--panel-edge` in zen.css) that dims the wallpaper lines under
 * its text.
 */
export function Panel(
  props: Omit<JSX.HTMLAttributes<HTMLElement>, "class"> & {
    as?: PanelTag;
    class?: string;
  },
) {
  const rest = omit(props, "as", "class");
  return (
    <Dynamic
      component={props.as ?? "div"}
      {...rest}
      class={cn("zen-panel", props.class)}
    />
  );
}
