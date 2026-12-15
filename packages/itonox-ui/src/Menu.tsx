/** @jsxImportSource @solidjs/web */
import {
  Menu,
  MenuContent as MenuContentPrimitive,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel as MenuGroupLabelPrimitive,
  MenuItem as MenuItemPrimitive,
  MenuSeparator as MenuSeparatorPrimitive,
  MenuSub,
  MenuSubContent as MenuSubContentPrimitive,
  MenuSubTrigger as MenuSubTriggerPrimitive,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import type { ComponentProps, ValidComponent } from "@solidjs/web";
import { omit } from "solid-js";
import { cn } from "./cn";
import { popupItem, popupSurface } from "./styles";

/*
 * The ui-sdk menu parts, styled as Zen's frosted context menus. Import menu
 * parts from here rather than from "@ui-sdk/solid/menu".
 */

export { Menu, MenuContextTrigger, MenuGroup, MenuSub, MenuTrigger };

type WithClass<T extends ValidComponent> = Omit<
  ComponentProps<T>,
  "class"
> & { class?: string };

export function MenuContent(props: WithClass<typeof MenuContentPrimitive>) {
  const rest = omit(props, "class");
  return <MenuContentPrimitive {...rest} class={cn(popupSurface, props.class)} />;
}

export function MenuSubContent(
  props: WithClass<typeof MenuSubContentPrimitive>,
) {
  const rest = omit(props, "class");
  return (
    <MenuSubContentPrimitive {...rest} class={cn(popupSurface, props.class)} />
  );
}

export function MenuItem(props: WithClass<typeof MenuItemPrimitive>) {
  const rest = omit(props, "class");
  return (
    <MenuItemPrimitive
      {...rest}
      class={cn(
        popupItem,
        "data-destructive:text-danger data-destructive:data-highlighted:bg-danger data-destructive:data-highlighted:text-white",
        props.class,
      )}
    />
  );
}

export function MenuSubTrigger(
  props: WithClass<typeof MenuSubTriggerPrimitive>,
) {
  const rest = omit(props, "class");
  return (
    <MenuSubTriggerPrimitive {...rest} class={cn(popupItem, props.class)} />
  );
}

export function MenuSeparator(props: WithClass<typeof MenuSeparatorPrimitive>) {
  const rest = omit(props, "class");
  return (
    <MenuSeparatorPrimitive
      {...rest}
      class={cn("mx-1.5 my-1 h-px bg-separator", props.class)}
    />
  );
}

export function MenuGroupLabel(
  props: WithClass<typeof MenuGroupLabelPrimitive>,
) {
  const rest = omit(props, "class");
  return (
    <MenuGroupLabelPrimitive
      {...rest}
      class={cn(
        "px-[9px] pt-1.5 pb-[3px] text-[11px] font-semibold text-fg-faint",
        props.class,
      )}
    />
  );
}
