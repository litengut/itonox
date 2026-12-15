import { prop, withProp } from "@itonox/core/properties";
import type { PropertyValues } from "@itonox/core/properties";

type Tagged = { properties?: PropertyValues };

/** Splits comma-separated tag text into normalized, unique tags. */
export function parseTags(value: string) {
  return [
    ...new Set(
      value
        .split(",")
        .map((tag) =>
          tag
            .trim()
            .replace(/^#+/, "")
            .trim()
            .toLowerCase()
            .replace(/\s*\/\s*/g, "/")
            .replace(/\s+/g, "-"),
        )
        .filter(Boolean),
    ),
  ];
}

/** A note's tags (the `tags` property), without anything that is not text. */
export function readTags(note: Tagged): string[] {
  const tags = prop(note, "tags");
  return Array.isArray(tags)
    ? tags.filter((tag): tag is string => typeof tag === "string")
    : [];
}

/** Whether a note's tags include `tag`, ignoring case. */
export function hasTag(note: Tagged | undefined, tag: string) {
  const key = tag.toLowerCase();
  return !!note && readTags(note).some((item) => item.toLowerCase() === key);
}

export function withTags<N extends Tagged>(note: N, tags: readonly string[]): N {
  if (!tags.length && !note.properties?.tags) return note;
  return withProp(note, "tags", tags.length ? [...tags] : undefined);
}

export function tagSearchName(tag: string) {
  return (tag.slice(tag.lastIndexOf("/") + 1) || tag).toLowerCase();
}
