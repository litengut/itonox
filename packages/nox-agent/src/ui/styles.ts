/** Tailwind classes shared by the Claude panel's popovers and lists. */

/** A search row with a hairline under it (model picker, chat list). */
export const pickerHeader =
  "mb-1.5 flex h-9 items-center border-b border-popover-border px-2 text-surface-muted";
export const pickerSearch = `${pickerHeader} gap-2`;
export const pickerSearchInput =
  "min-w-0 flex-1 bg-transparent text-popover-fg outline-none";

/** A row in the model picker: neutral hover, full width. */
export const pickerRow =
  "flex min-h-9 w-full cursor-default items-center gap-2.5 rounded-sm px-2 text-left text-[14px] text-popover-fg outline-none hover:bg-popover-fg/9 focus-visible:bg-popover-fg/9";
