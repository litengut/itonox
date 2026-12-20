import type {
  PropertyValues,
  PropertyId,
  PropertyType,
  AnyPropertyTypeSpec,
  PropertyValue,
  ValueOf,
} from "./types";

/** Anything that carries stored property values. */
type Carrier = { properties?: PropertyValues };

type SpecLookup = (id: string) => AnyPropertyTypeSpec | undefined;

/** Read a stored property value, typed through `PropertyTypes`. */
export function prop<Id extends string>(
  note: Carrier,
  id: Id,
): ValueOf<Id> | undefined {
  return note.properties?.[id] as ValueOf<Id> | undefined;
}

/** Return a note with the property set; `undefined` deletes it. Same note if unchanged. */
export function withProp<N extends Carrier, Id extends string>(
  note: N,
  id: Id,
  value: ValueOf<Id> | undefined,
): N {
  const current = note.properties?.[id];
  if (value === undefined) {
    if (!note.properties || !(id in note.properties)) return note;
    const { [id]: _removed, ...rest } = note.properties;
    return { ...note, properties: rest };
  }
  if (current === value) return note;
  return {
    ...note,
    properties: { ...note.properties, [id]: value as PropertyValue },
  };
}

/** True when a stored `tags` value holds `tag` (case-insensitive). */
export function hasTag(tags: unknown, tag: string): boolean {
  const wanted = tag.toLowerCase();
  return (
    Array.isArray(tags) &&
    tags.some((item) => typeof item === "string" && item.toLowerCase() === wanted)
  );
}

/** A stored `tags` value with `tag` appended when missing. */
export function withTag(tags: unknown, tag: string): string[] {
  const list = Array.isArray(tags)
    ? tags.filter((item): item is string => typeof item === "string")
    : [];
  return hasTag(list, tag) ? list : [...list, tag];
}

/** Validate an untrusted value; unregistered types keep the value untouched. */
export function parseValue(
  lookup: SpecLookup,
  type: PropertyType,
  raw: unknown,
): PropertyValue | undefined {
  const spec = lookup(type.id);
  if (!spec) return raw === undefined ? undefined : (raw as PropertyValue);
  return spec.parse(raw, type);
}

/** Plain text of a value; unregistered types show scalars as text. */
export function valueToText(
  lookup: SpecLookup,
  type: PropertyType,
  value: PropertyValue,
): string {
  const spec = lookup(type.id);
  if (spec) return spec.toText(value, type);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.join(", ");
  return typeof value === "object" && value !== null
    ? JSON.stringify(value)
    : String(value);
}

/** Sort order of two values; compares as text when the type has no `compare`. */
export function compareValues(
  lookup: SpecLookup,
  type: PropertyType,
  a: PropertyValue,
  b: PropertyValue,
): number {
  const compare = lookup(type.id)?.compare;
  if (compare) return compare(a, b);
  return valueToText(lookup, type, a).localeCompare(
    valueToText(lookup, type, b),
  );
}

/** Convert a value to a new type; unregistered target keeps the value. */
export function convertValue(
  lookup: SpecLookup,
  value: PropertyValue,
  from: PropertyType,
  to: PropertyType,
): PropertyValue | undefined {
  if (JSON.stringify(from) === JSON.stringify(to)) return value;
  const spec = lookup(to.id);
  if (!spec) return value;
  return spec.convert?.(value, from, to);
}
