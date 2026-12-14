import { isDerivedProperty, isReadOnlyProperty } from "./model";
import type {
  PropertyDefinition,
  PropertyOption,
  PropertyType,
  PropertyValue,
  Scalar,
  ScalarType,
} from "./types";

export type Parsed = { ok: true; value: Scalar | undefined } | { ok: false; error: string };

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export function isEmptyValue(value: PropertyValue | undefined): boolean {
  if (value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === "string" && value.trim() === "";
}

/** Turns typed text into a scalar of `type`; empty text clears the value. */
export function parseScalar(type: ScalarType, text: string): Parsed {
  const raw = text.trim();
  if (type === "checkbox") {
    if (/^(true|yes|1|on|checked)$/i.test(raw)) return { ok: true, value: true };
    if (/^(false|no|0|off|)$/i.test(raw)) return { ok: true, value: false };
    return { ok: false, error: "Use true or false" };
  }
  if (!raw) return { ok: true, value: undefined };
  if (type === "number") {
    const number = Number(raw.replace(/,/g, ""));
    return Number.isFinite(number)
      ? { ok: true, value: number }
      : { ok: false, error: "Enter a number" };
  }
  if (type === "date") {
    if (!isoDate.test(raw)) return { ok: false, error: "Use YYYY-MM-DD" };
    const date = new Date(`${raw}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(raw)
      ? { ok: true, value: raw }
      : { ok: false, error: "Not a real date" };
  }
  if (type === "url") {
    const candidate = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    try {
      const url = new URL(candidate);
      if (!/^https?:$/.test(url.protocol))
        return { ok: false, error: "Use an http or https link" };
      if (!url.hostname.includes(".") && url.hostname !== "localhost")
        return { ok: false, error: "Enter a full address" };
      return { ok: true, value: candidate };
    } catch {
      return { ok: false, error: "Enter a valid link" };
    }
  }
  return { ok: true, value: raw };
}

/** The text an input shows for a stored scalar. */
export function scalarInputText(value: Scalar | undefined): string {
  if (value === undefined) return "";
  return String(value);
}

export function scalarTypeOf(def: PropertyDefinition): ScalarType {
  if (def.type === "array") return def.itemType ?? "text";
  if (
    def.type === "text" ||
    def.type === "number" ||
    def.type === "date" ||
    def.type === "checkbox" ||
    def.type === "url"
  )
    return def.type;
  return "text";
}

export function asList(value: PropertyValue | undefined): Scalar[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** Moves the item at `from` to `to`, keeping duplicates in place. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item as T);
  return next;
}

export function replaceItem<T>(items: readonly T[], index: number, item: T): T[] {
  return items.map((current, at) => (at === index ? item : current));
}

export function removeItem<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, at) => at !== index);
}

/** Escape values that would otherwise be interpreted as query operators. */
export function propertyEquality(key: string, value: string) {
  const literal = /^(?:[=<>]|!=|empty$)/i.test(value) ? "=" + value : value;
  return `${key}:${literal}`;
}

export function propertyFilterTerm(key: string, value: string): string {
  const term = propertyEquality(key, value);
  return /\s|"/.test(term) ? JSON.stringify(term) : term;
}

export function findOption(def: PropertyDefinition, id: Scalar) {
  const exact = def.options?.find((option) => option.id === id);
  if (exact || typeof id !== "string") return exact;
  // Tag options use the tag name as ID, and tags match without case.
  const lower = id.toLowerCase();
  return def.options?.find((option) => option.id.toLowerCase() === lower);
}

export function findOptionByName(def: PropertyDefinition, name: string) {
  const wanted = name.trim().toLowerCase();
  return def.options?.find((option) => option.name.toLowerCase() === wanted);
}

export const isTagsDefinition = (def: PropertyDefinition) =>
  !!def.builtIn && def.key === "tags";

export const isSelectType = (type: PropertyType) =>
  type === "select" || type === "multi-select";

/** Definitions whose values the editor can change: not automatic or derived ones. */
export const isEditable = (def: PropertyDefinition) => !isReadOnlyProperty(def);

export type PropertyBadge = {
  key: string;
  def: PropertyDefinition;
  /** Text after the name, or an empty marker. */
  text: string;
  filter?: string;
  option?: PropertyOption;
  empty?: boolean;
  count?: number;
};

/** Card badges for the definitions marked `showOnCard`, one per value. */
export function cardBadges(
  defs: readonly PropertyDefinition[],
  read: (def: PropertyDefinition) => PropertyValue | undefined,
  text: (def: PropertyDefinition, value: Scalar) => string,
): PropertyBadge[] {
  const badges: PropertyBadge[] = [];
  for (const def of defs) {
    // Tags and the automatic dates have their own place on cards; derived
    // properties show here like custom ones.
    if (!def.showOnCard || def.type === "automatic") continue;
    if (def.builtIn && !isDerivedProperty(def)) continue;
    const items = asList(read(def)).filter((item) => !isEmptyValue(item));
    if (!items.length) {
      if (def.hideWhenEmpty === false)
        badges.push({ key: `${def.id}:empty`, def, text: "—", empty: true });
      continue;
    }
    items.forEach((item, index) => {
      const value = text(def, item);
      badges.push({
        key: `${def.id}:${index}:${String(item)}`,
        ...(index === 0 && def.type === "array" && { count: items.length }),
        def,
        text: value,
        filter: propertyFilterTerm(def.key, value),
        option: isSelectType(def.type) ? findOption(def, item) : undefined,
      });
    });
  }
  return badges;
}
