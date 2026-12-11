/** @jsxImportSource @solidjs/web */
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent as DialogContentPrimitive,
  DialogDescription as DialogDescriptionPrimitive,
  DialogTitle as DialogTitlePrimitive,
} from "@ui-sdk/solid/dialog";
import type { ComponentProps, JSX } from "@solidjs/web";
import { omit } from "solid-js";
import { cn } from "./cn";

export { Dialog, DialogClose };

/** The floating Zen card a dialog sits on, centered in the window. */
export const dialogClass =
  "fixed inset-auto top-1/2 left-1/2 m-0 box-border flex max-h-[calc(100vh-64px)] w-[min(440px,calc(100vw-32px))] translate-x-[-50%] translate-y-[-50%] flex-col gap-3.5 overflow-auto rounded-lg bg-surface p-[18px] text-surface-fg shadow-popover [transition:opacity_180ms_var(--ease-out),translate_0ms,scale_220ms_var(--ease-spring)] backdrop:bg-transparent data-starting-style:scale-96 data-starting-style:opacity-0 data-ending-style:scale-96 data-ending-style:opacity-0";

/**
 * Dialog content on a dimmed, blurred backdrop, styled as a floating Zen
 * card. `class` is merged over the defaults (see `cn`).
 */
export function DialogContent(
  props: Omit<ComponentProps<typeof DialogContentPrimitive>, "class"> & {
    class?: string;
    backdropClass?: string;
  },
) {
  const rest = omit(props, "class", "backdropClass");
  return (
    <>
      <DialogBackdrop
        class={cn(
          "fixed inset-0 bg-backdrop backdrop-blur-[3px] transition-opacity duration-180 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0",
          props.backdropClass,
        )}
      />
      <DialogContentPrimitive {...rest} class={cn(dialogClass, props.class)} />
    </>
  );
}

export function DialogTitle(
  props: Omit<ComponentProps<typeof DialogTitlePrimitive>, "class"> & {
    class?: string;
  },
) {
  const rest = omit(props, "class");
  return (
    <DialogTitlePrimitive
      {...rest}
      class={cn("m-0 text-[15px] font-semibold tracking-[-0.01em]", props.class)}
    />
  );
}

export function DialogDescription(
  props: Omit<ComponentProps<typeof DialogDescriptionPrimitive>, "class"> & {
    class?: string;
  },
) {
  const rest = omit(props, "class");
  return (
    <DialogDescriptionPrimitive
      {...rest}
      class={cn("m-0 text-[12.5px] leading-normal text-surface-muted", props.class)}
    />
  );
}

export function DialogHeader(props: { children: JSX.Element; class?: string }) {
  return (
    <header class={cn("flex flex-col gap-1", props.class)}>{props.children}</header>
  );
}

export function DialogFooter(props: { children: JSX.Element; class?: string }) {
  return (
    <footer class={cn("flex justify-end gap-2 pt-1", props.class)}>
      {props.children}
    </footer>
  );
}
