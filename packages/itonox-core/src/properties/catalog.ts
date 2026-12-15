import type { Component } from "solid-js";
import type {
  Property,
  PropertyContribution,
  PropertyEntry,
  PropertyRenderProps,
  PropertyType,
  SavedProperty,
} from "./types";

const normalize = (text: string) => text.trim().toLowerCase();
const slug = (text: string) => normalize(text).replace(/\s+/g, "-");

/**
 * Merge saved and contributed properties into catalog entries.
 * `defaultRender` resolves a type's registered renderer. A contributed key or
 * name that collides with an existing one gets a `system-` / `System ` prefix.
 *
 * A saved property with `owner: "user"` is user-defined. A saved property of
 * another owner is that owner's stored property with the user's edits (the
 * options of the tags, card settings): the contribution gives its name, key,
 * access and renderer, the saved copy its type (when the type id still
 * matches) and display settings. Saved copies whose contribution is gone
 * (the extension is off) or derived are ignored, not shown as user properties.
 */
export function buildCatalogEntries(
  saved: readonly SavedProperty[],
  contributions: { owner: string; contribution: PropertyContribution }[],
  defaultRender: (type: PropertyType) => Component<PropertyRenderProps>,
  options: { includeAllSaved?: boolean } = {},
): PropertyEntry[] {
  const entries: PropertyEntry[] = [];
  const standalone = options.includeAllSaved
    ? saved
    : saved.filter((p) => p.owner === "user");
  const edits = new Map(
    options.includeAllSaved
      ? []
      : saved.filter((p) => p.owner !== "user").map((p) => [p.id, p]),
  );
  for (const property of standalone)
    entries.push({
      property: { ...property, render: defaultRender },
    });
  const used = new Set(
    standalone.flatMap((p) => [normalize(p.key), normalize(p.name)]),
  );
  const ids = new Set(standalone.map((p) => p.id));
  for (const { owner, contribution } of contributions) {
    const def = contribution.property;
    if (ids.has(def.id)) continue;
    let { key, name } = def;
    while (used.has(normalize(key)) || used.has(normalize(name))) {
      key = "system-" + key;
      name = "System " + name;
    }
    used.add(normalize(key));
    used.add(normalize(name));
    const access: Property["access"] =
      "stored" in contribution ? contribution.property.access : (contribution.property.access ?? "readonly");
    const edit = "stored" in contribution ? edits.get(def.id) : undefined;
    const sameType = edit && edit.type.id === def.type.id;
    const property: Property = {
      ...def,
      key,
      name,
      access,
      owner,
      render: def.render ?? defaultRender,
      ...(edit && {
        ...(sameType && { type: edit.type }),
        ...(edit.icon !== undefined && { icon: edit.icon }),
        ...(edit.showOnCard !== undefined && { showOnCard: edit.showOnCard }),
        ...(edit.hideWhenEmpty !== undefined && {
          hideWhenEmpty: edit.hideWhenEmpty,
        }),
      }),
    };
    entries.push(
      "read" in contribution
        ? { property, read: contribution.read }
        : { property },
    );
  }
  return entries;
}

/** Find an entry by id, then key, then name (ignoring case and spacing). */
export function resolveEntry(
  entries: readonly PropertyEntry[],
  idKeyOrName: string,
): PropertyEntry | undefined {
  const ref = idKeyOrName.trim();
  const lower = ref.toLowerCase();
  const wanted = slug(ref);
  return (
    entries.find((e) => e.property.id === ref) ??
    entries.find((e) => e.property.key === ref) ??
    entries.find((e) => slug(e.property.key) === wanted) ??
    entries.find((e) => e.property.name.toLowerCase() === lower) ??
    entries.find((e) => slug(e.property.name) === wanted)
  );
}
