import type { Property, PropertyCatalog, PropertyEntry, PropertyValue } from "@itonox/core/properties";
import type { Note } from "@itonox/core/notes";
import { asList, isEmptyValue } from "@itonox/property-types/scalars";
import { propertyFilterTerm } from "./optionUsage";

export type PropertyBadge = {
  key: string;
  property: Property;
  /** One value (or a one-item list) for the property's renderer. */
  value?: PropertyValue;
  /** Text after the name, or an empty marker. */
  text: string;
  filter?: string;
  empty?: boolean;
  count?: number;
};

/**
 * Card badges for the properties marked `showOnCard`, one per value. Tags
 * and moments (created, modified…) have their own place on cards; other
 * built-ins and derived properties show here like custom ones.
 */
export function cardBadges(
  catalog: PropertyCatalog,
  entries: readonly PropertyEntry[],
  note: Note,
): PropertyBadge[] {
  const badges: PropertyBadge[] = [];
  for (const { property } of entries) {
    if (
      !property.showOnCard ||
      property.access === "hidden" ||
      property.id === "tags" ||
      catalog.isTypeOf(property.type, "datetime")
    )
      continue;
    const raw = catalog.read(note, property.id);
    const items = asList(raw).filter((item) => !isEmptyValue(item));
    if (!items.length) {
      if (property.hideWhenEmpty === false)
        badges.push({ key: `${property.id}:empty`, property, text: "—", empty: true });
      continue;
    }
    const many = Array.isArray(raw);
    items.forEach((item, index) => {
      const text = catalog.toText(property.type, item);
      badges.push({
        key: `${property.id}:${index}:${String(item)}`,
        ...(index === 0 && many && items.length > 1 && { count: items.length }),
        property,
        value: many ? [item] : item,
        text,
        filter: propertyFilterTerm(property.key, text),
      });
    });
  }
  return badges;
}
