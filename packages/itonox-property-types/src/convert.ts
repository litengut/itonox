import { optionsOf, type PropertyType, type PropertyValue, type Scalar } from "@itonox/core/properties";
import { asList } from "./scalars";

/** The text of each item of a value of type `from`: option names for choice types. */
export function itemTexts(value: PropertyValue, from: PropertyType): string[] {
  const options = optionsOf(from);
  return asList(value).map(
    (item) => options.find((option) => option.id === item)?.name ?? String(item),
  );
}

/**
 * The shared way a value changes type: every item goes through its text and
 * is read back by the target. Undefined when an item does not fit, or when
 * several values go to a single-valued target.
 */
export function convertViaText(
  value: PropertyValue,
  from: PropertyType,
  to: { multiple: boolean; item: (text: string) => Scalar | undefined },
): PropertyValue | undefined {
  const converted: Scalar[] = [];
  for (const text of itemTexts(value, from)) {
    const item = to.item(text);
    if (item === undefined) return undefined;
    converted.push(item);
  }
  if (to.multiple) return converted;
  return converted.length === 1 ? converted[0] : undefined;
}
