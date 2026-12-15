import type {
  Property,
  PropertyContribution,
  PropertyEntry,
  PropertyType,
  PropertyRenderProps,
} from "./types";
import type { Component } from "solid-js";

const normalize = (text: string) => text.trim().toLowerCase();

/**
 * Merge user-defined and contributed properties into catalog entries.
 * `defaultRender` resolves a type's registered renderer. A contributed key or
 * name that collides with an existing one gets a `system-` / `System ` prefix.
 */
export function buildCatalogEntries(
  userDefined: Property[],
  contributions: { owner: string; contribution: PropertyContribution }[],
  defaultRender: (type: PropertyType) => Component<PropertyRenderProps>,
): PropertyEntry[] {
  const entries: PropertyEntry[] = userDefined.map((property) => ({
    property: { ...property, owner: "user" },
  }));
  const used = new Set(
    userDefined.flatMap((p) => [normalize(p.key), normalize(p.name)]),
  );
  const ids = new Set(userDefined.map((p) => p.id));
  for (const { owner, contribution } of contributions) {
    const def = contribution.property;
    // A stored definition the user already saved wins (it carries their edits).
    if (ids.has(def.id)) continue;
    let { key, name } = def;
    while (used.has(normalize(key)) || used.has(normalize(name))) {
      key = "system-" + key;
      name = "System " + name;
    }
    used.add(normalize(key));
    used.add(normalize(name));
    const access = "stored" in contribution ? def.access : (def.access ?? "readonly");
    const property = {
      ...def,
      key,
      name,
      access,
      owner,
      render: def.render ?? defaultRender,
    } as Property;
    entries.push(
      "read" in contribution
        ? { property, read: contribution.read }
        : { property },
    );
  }
  return entries;
}

/** Find an entry by id, then key, then case-insensitive name. */
export function resolveEntry(
  entries: readonly PropertyEntry[],
  idKeyOrName: string,
): PropertyEntry | undefined {
  const ref = idKeyOrName.trim();
  const lower = ref.toLowerCase();
  return (
    entries.find((e) => e.property.id === ref) ??
    entries.find((e) => e.property.key === ref) ??
    entries.find((e) => e.property.name.toLowerCase() === lower)
  );
}
