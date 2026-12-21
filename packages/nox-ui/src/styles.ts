/*
 * Shared Tailwind class lists for parts that aren't a component of their own:
 * form fields, alerts and the popup surfaces. Pass them through `cn` to add
 * or override classes.
 */

/** A text field: a soft filled box that glows with the accent on focus. */
export const fieldInput =
  "box-border h-8 w-full rounded-sm bg-field px-2.5 text-inherit outline-none inset-ring inset-ring-transparent transition-[background-color,box-shadow] duration-120 placeholder:text-fg-faint hover:bg-field-hover focus:inset-ring-accent focus:ring-3 focus:ring-accent-soft";

/** A label above a field, in a column with it. */
export const field = "flex flex-col gap-1.5";
export const fieldLabel = "text-xs font-medium text-surface-muted";

/** A column of fields in a dialog. */
export const dialogForm = "flex flex-col gap-3";

export type AlertTone = "neutral" | "danger" | "warning";

/** An inline message box (errors, warnings, notes). */
export function alert(tone: AlertTone = "neutral") {
  return [
    "flex items-start gap-2 rounded-sm px-[11px] py-[9px] text-[12.5px] leading-[1.45] [&_code]:font-mono [&_code]:text-[0.92em]",
    tone === "danger"
      ? "bg-danger-soft text-danger"
      : tone === "warning"
        ? "bg-[color-mix(in_oklch,var(--warning)_14%,transparent)]"
        : "bg-field",
  ].join(" ");
}

/** The frosted glass every menu, popover and autocomplete list sits on. */
export const popupSurface =
  "box-border m-0 min-w-50 max-h-(--available-height) overflow-y-auto overscroll-contain rounded-md bg-popover p-[5px] text-[13px] text-popover-fg shadow-popover outline-none backdrop-blur-[24px] backdrop-saturate-[1.6] origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out data-starting-style:scale-96 data-starting-style:opacity-0 data-ending-style:scale-96 data-ending-style:opacity-0";

/** A row in a menu or autocomplete list; highlighted rows take the accent. */
export const popupItem =
  "group/item flex min-h-7 cursor-default items-center gap-2 rounded-sm px-[9px] whitespace-nowrap outline-none data-highlighted:bg-accent data-highlighted:text-accent-fg data-open:bg-accent data-open:text-accent-fg data-disabled:opacity-45";

/** Spinning loader icons. */
export const spin = "animate-spin-fast";

/** A checkbox with its label to the right (wrap both in a `<label>`). */
export const checkRow = "flex cursor-default items-start gap-[9px] leading-[1.45]";
export const checkbox =
  "mt-px inline-grid size-4 flex-none place-items-center rounded-[5px] bg-field-hover p-0 text-accent-fg inset-ring inset-ring-border transition-[background-color,box-shadow] duration-120 data-checked:bg-accent data-checked:inset-ring-0 data-disabled:opacity-50";
export const checkboxIndicator = "grid place-items-center";

/** An on/off switch (ui-sdk Switch + SwitchThumb). */
export const switchRoot =
  "group/switch relative h-5 w-[34px] flex-none rounded-full bg-field-hover p-0 inset-ring inset-ring-border transition-colors duration-160 data-checked:bg-accent data-checked:inset-ring-0";
export const switchThumb =
  "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-[0_1px_3px_oklch(0_0_0/30%)] transition-[translate] duration-200 ease-spring group-data-checked/switch:translate-x-3.5";

/** A segmented control (ui-sdk SegmentedControl) with a sliding indicator. */
export const segmented =
  "relative inline-flex rounded-md bg-field-hover p-[3px]";
export const segmentedIndicator =
  "absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-sm bg-surface shadow-active [transition:left_220ms_var(--ease-spring),width_220ms_var(--ease-spring)]";
export const segmentedItem =
  "relative inline-flex h-[26px] cursor-default items-center gap-1.5 bg-transparent px-3 text-[12.5px] font-medium text-surface-muted data-checked:text-surface-fg";

/** A smaller segmented control for toolbars and filters (Live/Source/Preview). */
export const segmentedCompact =
  "relative inline-flex rounded-md bg-field p-0.5";
export const segmentedCompactIndicator =
  "absolute top-(--segmented-control-indicator-top) bottom-(--segmented-control-indicator-bottom) left-(--segmented-control-indicator-left) w-(--segmented-control-indicator-width) rounded-sm bg-surface shadow-[0_1px_2px_oklch(0_0_0/14%),0_0_0_0.5px_oklch(0_0_0/8%)] transition-[left,width] duration-200 ease-out";
export const segmentedCompactItem =
  "relative z-1 inline-flex h-6 cursor-default items-center rounded-sm px-3 text-[12px] font-medium text-surface-muted data-checked:text-surface-fg";

/** A tag's icon on its color (add `tagColorClass` and `tagForeground`). */
export const tagIcon =
  "inline-grid size-4 flex-none place-items-center rounded-[5px]";
/** A tag's color dot (add `tagColorClass`). */
export const tagDot =
  "inline-block size-[9px] flex-none rounded-full inset-ring inset-ring-[oklch(0_0_0/12%)]";

/**
 * A layer kept alive in a stack and cross-faded in when `data-active` is
 * set (views, canvases, editors), so switching is instant.
 */
export const fadeLayer =
  "pointer-events-none invisible absolute inset-0 z-0 flex min-h-0 min-w-0 flex-col opacity-0 [transition:opacity_260ms_ease-out,visibility_0s_linear_260ms] [contain:strict] data-active:pointer-events-auto data-active:visible data-active:opacity-100 data-active:[transition:opacity_260ms_ease-out,visibility_0s]";

/** A raised card on the content surface (settings sections, dialog groups). */
export const card = "overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border";
/** A card holding a column of fields. */
export const cardSection = "flex flex-col gap-3 rounded-lg bg-surface-2 p-3.5 inset-ring inset-ring-border";
/** A small uppercase heading above a group of fields. */
export const sectionLabel =
  "m-0 flex items-baseline gap-2 text-[11px] font-semibold tracking-[0.04em] text-surface-muted uppercase";
/**
 * The dot-grid backdrop (`bg-dots`, see theme.css) for stages, canvases and
 * empty states: content sits on it like a sheet on a desk.
 */
export const dotStage = "bg-dots";
/** A sheet floating on a dot stage: a preview, a canvas, a placeholder. */
export const stageSheet =
  "overflow-hidden rounded-md bg-surface shadow-[0_0_0_1px_var(--border),0_12px_32px_-12px_oklch(0_0_0/25%)]";
