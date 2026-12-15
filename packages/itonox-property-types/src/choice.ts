import { z } from "zod";
import type { PropertyOption, Scalar } from "@itonox/core/properties";

/** An option: an id, a name and an opaque look (see `look.ts`). */
export const optionSchema = z.object({
  id: z.string(),
  name: z.string(),
  look: z.json().optional(),
});

/**
 * The settings of select and multi-select. `open` choice properties (tags)
 * accept values that are not listed: options then only carry looks.
 */
export const choiceConfig = z.object({
  options: z.array(optionSchema),
  open: z.boolean().optional(),
});
export type ChoiceConfig = z.infer<typeof choiceConfig>;

/** The option with this id; open properties match ids without case (tag names). */
export function findOption(
  type: { options: readonly PropertyOption[]; open?: boolean },
  id: Scalar,
): PropertyOption | undefined {
  const exact = type.options.find((option) => option.id === id);
  if (exact || !type.open || typeof id !== "string") return exact;
  const lower = id.toLowerCase();
  return type.options.find((option) => option.id.toLowerCase() === lower);
}

export function findOptionByName(
  type: { options: readonly PropertyOption[] },
  name: string,
): PropertyOption | undefined {
  const wanted = name.trim().toLowerCase();
  return type.options.find((option) => option.name.toLowerCase() === wanted);
}

/** Whether `item` may be stored: a listed option, or any non-blank text when open. */
export function validChoice(type: ChoiceConfig, item: unknown): item is string {
  if (typeof item !== "string") return false;
  return type.open ? !!item.trim() : type.options.some((o) => o.id === item);
}

export function choiceText(type: ChoiceConfig, item: Scalar): string {
  return findOption(type, item)?.name ?? String(item);
}
