import type { AppStore } from "@itonox/core/register";
import { tagLook, type TagAppearance } from "./sidebarModel";
import { normalizeTag } from "@itonox/query/tagQuery";
import type { PropertyDefinition, PropertyOption } from "./types";

// A tag's color and icon live on the options of the built-in tags property. An
// option's ID is the tag name itself, so stored note values stay readable.

const sameTag = (option: PropertyOption, tag: string) =>
  normalizeTag(option.name) === normalizeTag(tag);

/** The tags property with `tag`'s option added, or its look changed. */
export function withTagOption(
  def: PropertyDefinition,
  tag: string,
  look: TagAppearance = {},
): PropertyDefinition {
  const options = def.options ?? [];
  const { id, name, color, icon } = tagLook(tag, options);
  const option: PropertyOption = { id, name, color, icon, ...look };
  const found = options.some((item) => sameTag(item, tag));
  return {
    ...def,
    options: found
      ? options.map((item) => (sameTag(item, tag) ? option : item))
      : [...options, option],
  };
}

/** The tags property without `tag`'s option. */
export function withoutTagOption(def: PropertyDefinition, tag: string): PropertyDefinition {
  return { ...def, options: (def.options ?? []).filter((item) => !sameTag(item, tag)) };
}

/** The tags property with `tag` renamed to `next`, keeping its look. */
export function withRenamedTagOption(
  def: PropertyDefinition,
  tag: string,
  next: string,
): PropertyDefinition {
  const { color, icon } = tagLook(tag, def.options ?? []);
  return withTagOption(withoutTagOption(def, tag), next, { color, icon });
}

/** Saves a tag's color and/or icon on the tags property. */
export function setTagLook(
  app: Pick<AppStore, "propertyDefinition" | "saveProperty">,
  tag: string,
  look: TagAppearance,
) {
  const def = app.propertyDefinition("tags");
  return !!def && app.saveProperty(withTagOption(def, tag, look));
}

/** Goes back to the default color and icon by dropping the tag's option. */
export function resetTagLook(
  app: Pick<AppStore, "propertyDefinition" | "saveProperty">,
  tag: string,
) {
  const def = app.propertyDefinition("tags");
  return !!def && app.saveProperty(withoutTagOption(def, tag));
}
