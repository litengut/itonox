import { twMerge } from "tailwind-merge";

type ClassValue = string | false | null | undefined | 0 | ClassValue[];

function flatten(value: ClassValue, out: string[]) {
  if (Array.isArray(value)) {
    for (const item of value) flatten(item, out);
  } else if (value) {
    out.push(value);
  }
}

/**
 * Joins Tailwind class lists, dropping falsy entries, and lets later classes
 * win over earlier ones that set the same property (`cn("px-2", "px-4")` is
 * `"px-4"`), so components can take a `class` prop that overrides defaults.
 */
export function cn(...values: ClassValue[]) {
  const out: string[] = [];
  flatten(values, out);
  return twMerge(out.join(" "));
}
