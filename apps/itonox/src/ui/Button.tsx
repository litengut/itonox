/** @jsxImportSource @solidjs/web */
import { Button as ButtonPrimitive } from "@ui-sdk/solid/button";
import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "destructive"
  | "link";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "icon-xs" | "icon-sm" | "icon";

/** Class list for elements that should look like a button but aren't one. */
export function buttonClass(
  variant: ButtonVariant = "ghost",
  size: ButtonSize = "md",
) {
  return `btn btn-${variant} btn-${size}`;
}

/**
 * The shared button. Styling lives in styles/zen.css (`.btn`, `.btn-ghost`,
 * `.btn-sm`, …). Defaults to a ghost button, the Zen sidebar look.
 */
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
      class={`${buttonClass(props.variant, props.size)}${
        props.class ? ` ${props.class}` : ""
      }`}
    />
  );
}
