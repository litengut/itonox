import { optionsOf, type Property, type PropertyCatalog, type PropertyOption, type PropertyType } from "@itonox/core/properties";
import type { Note } from "@itonox/core/notes";
import type { IconNode } from "@itonox/ui/Icon";
import { tagIcons } from "@itonox/property-types/look";

/*
 * Pure helpers for the Properties settings: type labels and icons, which
 * conversions the editor offers, and list filtering. The catalog still has the
 * last word: `redefine` rejects a conversion it can't apply.
 */

/** A way to start or convert a property: a registered type with its settings. */
export type TypeChoice = {
  key: string;
  label: string;
  icon: IconNode;
  type: PropertyType;
};

/** The key that tells two choices apart: the type id and its fixed settings. */
export const choiceKey = (type: PropertyType) => JSON.stringify({ ...type, options: undefined });

/** What a new property can be created as: every creatable type, with each of its presets. */
export function creatableChoices(catalog: PropertyCatalog): TypeChoice[] {
  return catalog.types().flatMap((spec) => {
    if (!spec.userCreatable) return [];
    const presets = spec.presets?.length
      ? spec.presets
      : [{ label: spec.label, config: {} }];
    return presets.flatMap((preset) => {
      const type = catalog.parseType({ id: spec.id, ...preset.config });
      return type ? [{ key: choiceKey(type), label: preset.label, icon: spec.icon, type }] : [];
    });
  });
}

/** The choice a property's type is, or a plain one for types that are not creatable. */
export function choiceOf(catalog: PropertyCatalog, type: PropertyType): TypeChoice {
  const key = choiceKey(type);
  const found = creatableChoices(catalog).find((choice) => choice.key === key);
  if (found) return found;
  const spec = catalog.spec(type.id);
  return { key, label: spec?.label ?? type.id, icon: spec?.icon ?? [], type };
}

/** "Text", or "List of numbers". */
export const describeType = (catalog: PropertyCatalog, type: PropertyType) =>
  choiceOf(catalog, type).label;

/** A property's own icon, or its type's. */
export function propertyIcon(catalog: PropertyCatalog, property: Property): IconNode {
  const own = Object.entries(tagIcons).find(([name]) => name === property.icon);
  return own?.[1] ?? choiceOf(catalog, property.type).icon;
}

/**
 * Types a property can be converted to, the current one first. Values carry
 * over through their text (the catalog rejects a conversion that would lose
 * one). Properties the app owns never convert.
 */
export function compatibleChoices(catalog: PropertyCatalog, property: Property): TypeChoice[] {
  const current = choiceOf(catalog, property.type);
  if (property.owner !== "user" || catalog.get(property.id)?.read) return [current];
  return [current, ...creatableChoices(catalog).filter((choice) => choice.key !== current.key)];
}

/**
 * Options for converting a property to a select: its current options plus
 * one per distinct value notes hold (case-insensitive), so every value has an
 * option to land on.
 */
export function optionsForValues(
  catalog: PropertyCatalog,
  property: Property,
  notes: readonly Note[],
  newId: () => string = () => crypto.randomUUID(),
): PropertyOption[] {
  const options = [...optionsOf(property.type)];
  const known = new Set(options.map((option) => option.name.trim().toLowerCase()));
  for (const note of notes) {
    const value = catalog.read(note, property.id);
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      const name = catalog.toText(property.type, item).trim();
      if (!name || known.has(name.toLowerCase())) continue;
      known.add(name.toLowerCase());
      options.push({ id: newId(), name });
    }
  }
  return options;
}

/** Built-ins first (Tags, then the dates), then the rest by name. */
export function sortProperties(properties: readonly Property[]): Property[] {
  const builtInOrder = ["tags", "created", "modified", "opened"];
  const rank = (property: Property) => {
    if (property.owner === "user") return builtInOrder.length;
    const index = builtInOrder.indexOf(property.id);
    return index < 0 ? builtInOrder.length - 1 : index;
  };
  return [...properties].sort(
    (a, b) =>
      rank(a) - rank(b) || (a.owner === "user" ? a.name.localeCompare(b.name) : 0),
  );
}

/** Case-insensitive match on name, key, type and option names. */
export function matchesQuery(
  catalog: PropertyCatalog,
  property: Property,
  query: string,
): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = [
    property.name,
    property.key,
    describeType(catalog, property.type),
    ...optionsOf(property.type).map((option) => option.name),
  ]
    .join(" ")
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}
