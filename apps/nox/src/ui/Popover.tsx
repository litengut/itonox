/** @jsxImportSource @solidjs/web */
import {
  Popover,
  PopoverContent as PopoverContentPrimitive,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import {
  Tooltip,
  TooltipContent as TooltipContentPrimitive,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";
import { cn } from "./cn";
import { popupSurface } from "./styles";

/*
 * The ui-sdk popover and tooltip, styled for Zen. Import them from here
 * rather than from "@ui-sdk/solid/popover" or "@ui-sdk/solid/tooltip".
 */

export { Popover, PopoverTrigger, Tooltip, TooltipTrigger };

export function PopoverContent(
  props: Omit<ComponentProps<typeof PopoverContentPrimitive>, "class"> & {
    class?: string;
  },
) {
  const rest = omit(props, "class");
  return (
    <PopoverContentPrimitive {...rest} class={cn(popupSurface, props.class)} />
  );
}

export function TooltipContent(
  props: Omit<ComponentProps<typeof TooltipContentPrimitive>, "class"> & {
    class?: string;
  },
) {
  const rest = omit(props, "class");
  return (
    <TooltipContentPrimitive
      {...rest}
      class={cn(
        "m-0 rounded-sm bg-[oklch(0.2_0.01_var(--space-h)/92%)] px-2 py-1 text-[11.5px] text-[oklch(0.97_0_0)] shadow-[0_4px_14px_oklch(0_0_0/25%)] backdrop-blur-md transition-opacity duration-120 data-starting-style:opacity-0 data-ending-style:opacity-0",
        props.class,
      )}
    />
  );
}
