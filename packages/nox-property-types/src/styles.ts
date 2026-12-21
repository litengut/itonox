/** Tailwind classes shared by the property editors (panel rows and fields). */

/** A one-line text field in a property row. */
export const propertyInput =
  "box-border h-6 min-w-0 flex-1 rounded-sm bg-transparent px-1.5 text-[12px] text-surface-fg outline-none placeholder:text-fg-faint hover:bg-field focus:bg-field focus:shadow-[inset_0_0_0_1px_var(--accent)] aria-invalid:shadow-[inset_0_0_0_1px_var(--danger)]";

/** A 20px square icon button beside a property value. Add a hover style. */
export const propertyIconButton =
  "mt-0.5 grid size-5 flex-none cursor-default place-items-center rounded-sm text-surface-muted";

/** Hover fill for property buttons. */
export const propertyHover = "hover:bg-field-hover hover:text-surface-fg";

/** A small text button ("Add item", "Add property"). */
export const propertyAddButton =
  "inline-flex h-[22px] cursor-default items-center gap-[5px] self-start rounded-sm px-1.5 text-[11.5px] text-fg-faint";

/** An option as a colored pill; a remove button tightens its right edge. */
export const propertyChip =
  "box-border inline-flex h-5 max-w-full items-center gap-0.5 rounded-full pr-1 pl-2 text-[11px] font-medium not-has-[.property-chip-remove]:pr-2";
