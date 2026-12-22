import type { Property, PropertyOption } from "@nox/core/properties";
import type { CoreServices } from "@nox/core/extensions";
import { readTags } from "@nox/query/tags";
import type { Note } from "@nox/core/notes";
import {
  lookValue,
  shownLook,
  type TagColor,
  type TagIcon,
} from "@nox/property-types/look";

const normalizeTag = (tag: string) => tag.toLowerCase();

/** A tag as listed in the UI: its saved option, with the default look filled in. */
export type SidebarTag = { id: string; name: string; color: TagColor; icon: TagIcon };

/** A change to a tag's color and/or icon. */
export type TagAppearance = Partial<Pick<SidebarTag, "color" | "icon">>;

/** The look of a tag: its option's color and icon, else the deterministic default. */
export function tagLook(tag: string, options: readonly PropertyOption[]): SidebarTag {
  const key = normalizeTag(tag);
  const option = options.find((item) => normalizeTag(item.name) === key);
  return {
    id: option?.id ?? tag,
    name: option?.name ?? tag,
    ...shownLook(option ?? { name: tag }),
  };
}

/** Every tag of the library: the tags property's options plus the tags notes use. */
export function sidebarTags(notes: Note[], options: readonly PropertyOption[]): SidebarTag[] {
  const tags = new Map<string, SidebarTag>();
  for (const option of options) {
    const key = normalizeTag(option.name);
    // The first option with a name wins, as in `tagLook`.
    if (!tags.has(key)) tags.set(key, tagLook(option.name, [option]));
  }
  for (const note of notes) {
    for (const tag of readTags(note)) {
      const key = normalizeTag(tag);
      if (!tags.has(key)) tags.set(key, tagLook(tag, []));
    }
  }
  return [...tags.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Tags whose badges are hidden on note cards in the All notes view. */
export function parseHiddenOverviewTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((tag): tag is string => typeof tag === "string")
        .map((tag) => normalizeTag(tag.trim()))
        .filter(Boolean),
    ),
  ];
}

// A tag's color and icon live in the `look` of the options of the tags
// property. An option's ID is the tag name itself, so stored note values stay readable.

const sameTag = (option: PropertyOption, tag: string) =>
  normalizeTag(option.name) === normalizeTag(tag);

/** The options of a tags-like property (a multi-select), else none. */
export function tagOptionsOf(property: Property | undefined): readonly PropertyOption[] {
  return property?.type.id === "multi-select" ? property.type.options : [];
}

function withOptions(property: Property, options: PropertyOption[]): Property {
  const { type } = property;
  return type.id === "multi-select"
    ? { ...property, type: { ...type, options } }
    : property;
}

/** The tags property with `tag`'s option added, or its look changed. */
export function withTagOption(
  property: Property,
  tag: string,
  look: TagAppearance = {},
): Property {
  const options = tagOptionsOf(property);
  const { id, name, color, icon } = tagLook(tag, options);
  const stored = lookValue({ color, icon, ...look });
  const option: PropertyOption = { id, name, ...(stored && { look: stored }) };
  const found = options.some((item) => sameTag(item, tag));
  return withOptions(
    property,
    found
      ? options.map((item) => (sameTag(item, tag) ? option : item))
      : [...options, option],
  );
}

/** The tags property without `tag`'s option. */
export function withoutTagOption(property: Property, tag: string): Property {
  return withOptions(
    property,
    tagOptionsOf(property).filter((item) => !sameTag(item, tag)),
  );
}

/** The tags property with `tag` renamed to `next`, keeping its look. */
export function withRenamedTagOption(property: Property, tag: string, next: string): Property {
  const { color, icon } = tagLook(tag, tagOptionsOf(property));
  return withTagOption(withoutTagOption(property, tag), next, { color, icon });
}

/** Saves a tag's color and/or icon on the tags property. */
export function setTagLook(
  services: Pick<CoreServices, "properties" | "propertyActions">,
  tag: string,
  look: TagAppearance,
) {
  const property = services.properties.get("tags")?.property;
  return !!property && services.propertyActions.saveProperty(withTagOption(property, tag, look));
}

/** Goes back to the default color and icon by dropping the tag's option. */
export function resetTagLook(
  services: Pick<CoreServices, "properties" | "propertyActions">,
  tag: string,
) {
  const property = services.properties.get("tags")?.property;
  return !!property && services.propertyActions.saveProperty(withoutTagOption(property, tag));
}
