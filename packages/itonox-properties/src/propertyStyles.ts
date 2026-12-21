/** Tailwind classes shared by the properties panel and the Note Info dialog. */

/** Name, value and trailing buttons; a row with a stamp button gets a fourth column. */
export const propertyRow =
  "group/row grid min-h-[26px] grid-cols-[minmax(80px,140px)_minmax(0,1fr)_20px] items-start gap-2 rounded-sm px-1 py-px focus-within:bg-field-hover/60 hover:bg-field-hover/60 has-[.property-stamp-btn]:grid-cols-[minmax(80px,140px)_minmax(0,1fr)_20px_20px] has-[.property-stamp-btn]:gap-x-1.5 has-[.property-stamp-btn]:gap-y-1";

/** `property-name` / `property-value` also mark the cells for query highlights. */
export const propertyName =
  "property-name inline-flex h-6 min-w-0 items-center gap-1.5 text-surface-muted";
export const propertyValue = "property-value flex min-h-6 min-w-0 items-center";

export const propertyBody = "flex flex-col gap-0.5 pt-1 pb-1.5";

export const propertyCount =
  "box-border h-4 min-w-4 rounded-full bg-surface-2 px-1 text-center text-[10.5px] leading-4 shadow-[inset_0_0_0_1px_var(--border)]";
