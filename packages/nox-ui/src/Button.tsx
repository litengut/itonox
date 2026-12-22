/** @jsxImportSource @solidjs/web */
import { Button as ButtonPrimitive } from "@ui-sdk/solid/button";
import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";
import { cn } from "./cn";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "destructive"
  | "link";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "icon-xs" | "icon-sm" | "icon";

const base =
  "inline-flex flex-none cursor-default items-center justify-center gap-1.5 rounded-sm bg-transparent font-medium whitespace-nowrap text-inherit app-no-drag transition-[background-color,color,box-shadow,opacity,transform,filter] duration-120 ease-out enabled:active:scale-97 disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45";

// The colored variants force their text color: zen.css resets every button to
// `color: inherit` outside the cascade layers, which beats plain utilities.
const variants: Record<ButtonVariant, string> = {
  ghost:
    "hover:bg-hover aria-expanded:bg-hover data-open:bg-hover aria-pressed:bg-active aria-pressed:shadow-active",
  primary:
    "bg-accent text-accent-fg! shadow-[inset_0_1px_0_oklch(1_0_0/20%),0_0_0_0.5px_oklch(0_0_0/14%),0_1px_2px_oklch(0_0_0/18%)] hover:brightness-106",
  secondary: "bg-field shadow-[inset_0_0_0_0.5px_var(--field-edge)] hover:bg-field-hover",
  outline: "inset-ring inset-ring-border hover:bg-hover",
  destructive:
    "bg-danger-soft text-danger! hover:bg-[color-mix(in_oklch,var(--danger)_20%,transparent)]",
  link: "h-auto! p-0! text-accent hover:underline",
};

const sizes: Record<ButtonSize, string> = {
  xs: "h-[22px] gap-1 rounded-[7px] px-2 text-[11.5px]",
  sm: "h-7 px-2.5 text-[12.5px]",
  md: "h-8 rounded-[10px] px-[13px]",
  lg: "h-[38px] rounded-md px-4 text-sm",
  "icon-xs": "size-[22px] rounded-[7px] p-0",
  "icon-sm": "size-7 p-0",
  icon: "size-8 rounded-[10px] p-0",
};

/** Class list for elements that should look like a button but aren't one. */
export function buttonClass(
  variant: ButtonVariant = "ghost",
  size: ButtonSize = "md",
  className?: string,
) {
  return cn(base, sizes[size], variants[variant], className);
}

/** The shared button. Defaults to a ghost button, the Zen sidebar look. */
export function Button(
  props: Omit<ComponentProps<typeof ButtonPrimitive>, "class"> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
    class?: string;
  },
) {
  const rest = omit(props, "variant", "size", "class");
  return (
    <ButtonPrimitive
      {...rest}
      class={buttonClass(props.variant, props.size, props.class)}
    />
  );
}
