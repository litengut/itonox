/** @jsxImportSource @solidjs/web */
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent as DialogContentPrimitive,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import type { ComponentProps, JSX } from "@solidjs/web";
import { omit } from "solid-js";

export { Dialog, DialogClose, DialogDescription, DialogTitle };

/**
 * Dialog content on a dimmed, blurred backdrop. Styled as a floating Zen
 * card in styles/zen.css (`[data-slot="dialog-content"]`).
 */
export function DialogContent(
  props: Omit<ComponentProps<typeof DialogContentPrimitive>, "class"> & {
    class?: string;
  },
) {
  const rest = omit(props, "class");
  return (
    <>
      <DialogBackdrop class="dialog-backdrop" />
      <DialogContentPrimitive {...rest} class={props.class ? `dialog ${props.class}` : "dialog"} />
    </>
  );
}

export function DialogHeader(props: { children: JSX.Element; class?: string }) {
  return <header class={["dialog-header", props.class]}>{props.children}</header>;
}

export function DialogFooter(props: { children: JSX.Element; class?: string }) {
  return <footer class={["dialog-footer", props.class]}>{props.children}</footer>;
}
