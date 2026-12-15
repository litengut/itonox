import type { Scalar } from "@itonox/core/properties";

/** The value kinds a text field, a list item or a scalar type can hold. */
export type ScalarKind = "text" | "number" | "date" | "checkbox" | "url";
export const scalarKinds: readonly ScalarKind[] = [
  "text",
  "number",
  "date",
  "checkbox",
  "url",
];

export type Parsed = { ok: true; value: Scalar | undefined } | { ok: false; error: string };

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `value` is a real calendar day, `YYYY-MM-DD`. */
export function isDayKey(value: string) {
  if (!isoDate.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** `YYYY-MM-DD` of a timestamp, in local time. */
export function dayKey(timestamp: number) {
  const date = new Date(timestamp);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function isWebUrl(value: string) {
  try {
    return ["https:", "http:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** Whether an untrusted value is a valid scalar of `kind`. */
export function validScalar(kind: ScalarKind, value: unknown): value is Scalar {
  switch (kind) {
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "checkbox":
      return typeof value === "boolean";
    case "date":
      return typeof value === "string" && isDayKey(value);
    case "url":
      return typeof value === "string" && isWebUrl(value);
    case "text":
      return typeof value === "string";
  }
}

/** Turns typed text into a scalar of `kind`; empty text clears the value. */
export function parseInput(kind: ScalarKind, text: string): Parsed {
  const raw = text.trim();
  if (kind === "checkbox") {
    if (/^(true|yes|1|on|checked)$/i.test(raw)) return { ok: true, value: true };
    if (/^(false|no|0|off|)$/i.test(raw)) return { ok: true, value: false };
    return { ok: false, error: "Use true or false" };
  }
  if (!raw) return { ok: true, value: undefined };
  if (kind === "number") {
    const number = Number(raw.replace(/,/g, ""));
    return Number.isFinite(number)
      ? { ok: true, value: number }
      : { ok: false, error: "Enter a number" };
  }
  if (kind === "date") {
    if (!isoDate.test(raw)) return { ok: false, error: "Use YYYY-MM-DD" };
    return isDayKey(raw)
      ? { ok: true, value: raw }
      : { ok: false, error: "Not a real date" };
  }
  if (kind === "url") {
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

/** The scalar a piece of text becomes when a property changes type; undefined if it does not fit. */
export function scalarFromText(kind: ScalarKind, text: string): Scalar | undefined {
  let value: Scalar = text;
  if (kind === "number") value = text.trim() ? Number(text) : text;
  else if (kind === "checkbox" && /^(true|false)$/i.test(text))
    value = text.toLowerCase() === "true";
  return validScalar(kind, value) ? value : undefined;
}

/** The text an input shows for a stored scalar. */
export function scalarInputText(value: Scalar | undefined): string {
  return value === undefined ? "" : String(value);
}

export function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === "string" && value.trim() === "";
}

export function asList(value: unknown): Scalar[] {
  if (value === undefined || value === null) return [];
  const items: unknown[] = Array.isArray(value) ? value : [value];
  return items.filter(
    (item): item is Scalar =>
      typeof item === "string" || typeof item === "number" || typeof item === "boolean",
  );
}

/** Moves the item at `from` to `to`, keeping duplicates in place. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item === undefined) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

export function replaceItem<T>(items: readonly T[], index: number, item: T): T[] {
  return items.map((current, at) => (at === index ? item : current));
}

export function removeItem<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, at) => at !== index);
}
