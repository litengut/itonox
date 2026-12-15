import { z } from "zod";
import type { Json } from "@itonox/core/properties";

/**
 * The format of properties.json (CONCEPT §8). Version 3 is current. Older
 * files (version 1 or 2: a string `type`, option colors and icons, `itemType`,
 * "array", "automatic") are migrated in memory by `migratePropertiesFile`, so
 * the next save writes version 3.
 *
 * The library does not know the property types, so a stored type is just an
 * object with an `id`; the app validates its settings against the registry.
 */

const typeSchema = z.looseObject({ id: z.string() });
const lookSchema: z.ZodType<Json> = z.json();

const storedPropertySchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  name: z.string(),
  type: typeSchema,
  access: z.enum(["editable", "readonly", "hidden"]),
  /** "user", or the extension whose stored property the user edited. */
  owner: z.string().min(1),
  icon: z.string().optional(),
  showOnCard: z.boolean().optional(),
  hideWhenEmpty: z.boolean().optional(),
});

const customTypeSchema = z.object({
  id: z.templateLiteral(["custom:", z.string()]),
  name: z.string(),
  icon: z.string().optional(),
  base: typeSchema,
});

const configSchema = z.object({
  version: z.literal(3),
  properties: z.array(storedPropertySchema),
  customTypes: z.array(customTypeSchema).default([]),
  hiddenOverviewTags: z.array(z.string()).default([]),
  migrated: z.array(z.string()).optional(),
});

export type StoredProperty = z.infer<typeof storedPropertySchema>;
export type StoredCustomType = z.infer<typeof customTypeSchema>;
/** `properties.json`, version 3. */
export type PropertyConfig = z.infer<typeof configSchema>;

/** A migrated file, and whether it came from an older format (so it should be written back). */
export type LoadedPropertyConfig = { config: PropertyConfig; legacy: boolean };

// --------------------------------------------------------------- legacy

const legacyOption = z.looseObject({
  id: z.string(),
  name: z.string(),
  color: z.string().optional(),
  icon: z.string().optional(),
});

const legacyDefinition = z.looseObject({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  type: z.string(),
  itemType: z.string().optional(),
  options: z.array(legacyOption).optional(),
  icon: z.string().optional(),
  showOnCard: z.boolean().optional(),
  hideWhenEmpty: z.boolean().optional(),
  builtIn: z.boolean().optional(),
  source: z.string().optional(),
});

const legacyConfig = z.looseObject({
  definitions: z.array(z.unknown()),
  hiddenOverviewTags: z.array(z.unknown()).optional(),
  migrated: z.array(z.string()).optional(),
  /** The sidebar's tag looks, from before they lived on the tags options. */
  categories: z.unknown().optional(),
});

/** Built-in properties of old files, and the extension that owns each today. */
const builtinOwners: Record<string, string> = {
  tags: "property-types",
  path: "property-types",
  template: "property-types",
  "read-only": "property-types",
  summary: "agent",
  description: "agent",
  terms: "agent",
};
const scalarTypes = new Set(["text", "number", "date", "checkbox", "url"]);

function legacyColor(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  const color = value.toLowerCase();
  // Older versions stored a bare hue name ("Sky"), which means its 500 shade.
  return /^[a-z]+$/.test(color) ? `${color}-500` : color;
}

function legacyLook(color: unknown, icon: unknown): Json | undefined {
  const look: { [key: string]: Json } = {};
  const shade = legacyColor(color);
  if (shade) look.color = shade;
  if (typeof icon === "string" && icon) look.icon = icon;
  return Object.keys(look).length ? look : undefined;
}

function migrateDefinition(raw: unknown): StoredProperty | undefined {
  const parsed = legacyDefinition.safeParse(raw);
  if (!parsed.success) return undefined;
  const def = parsed.data;
  // Derived properties were registered at runtime; stale copies and the
  // automatic dates (now read-only built-ins from code) are dropped.
  if (def.source !== undefined || def.type === "automatic") return undefined;
  const owner = def.builtIn ? builtinOwners[def.id] : "user";
  if (!owner) return undefined;
  const options = (def.options ?? []).map((option) => {
    const look = legacyLook(option.color, option.icon);
    return { id: option.id, name: option.name, ...(look && { look }) };
  });
  let type: StoredProperty["type"];
  if (scalarTypes.has(def.type)) type = { id: def.type };
  else if (def.type === "select") type = { id: "select", options };
  else if (def.type === "multi-select")
    type = { id: "multi-select", options, ...(def.id === "tags" && { open: true }) };
  else if (def.type === "array") {
    const item = def.itemType && scalarTypes.has(def.itemType) ? def.itemType : "text";
    type = { id: "list", item };
  } else return undefined;
  return {
    id: def.id,
    key: def.key,
    name: def.name,
    type,
    access: "editable",
    owner,
    ...(def.icon && { icon: def.icon }),
    ...(def.showOnCard !== undefined && { showOnCard: def.showOnCard }),
    ...(def.hideWhenEmpty !== undefined && { hideWhenEmpty: def.hideWhenEmpty }),
  };
}

const storedOption = z.object({
  id: z.string(),
  name: z.string(),
  look: lookSchema.optional(),
});

function storedOptions(type: StoredProperty["type"]) {
  return z.array(storedOption).catch([]).parse(type.options);
}

/** Saved sidebar categories become options of the tags property. */
function applyCategories(properties: StoredProperty[], categories: unknown) {
  if (!Array.isArray(categories) || !categories.length) return properties;
  const looks = new Map<string, Json | undefined>();
  for (const entry of categories) {
    if (typeof entry === "string") looks.set(entry, undefined);
    else if (
      z.looseObject({ tag: z.string() }).safeParse(entry).success &&
      !z.looseObject({ automatic: z.literal(true) }).safeParse(entry).success
    ) {
      const { tag, color, icon } = z
        .looseObject({ tag: z.string(), color: z.unknown(), icon: z.unknown() })
        .parse(entry);
      looks.set(tag, legacyLook(color, icon));
    }
  }
  if (!looks.size) return properties;
  const existing = properties.find((p) => p.id === "tags");
  const base: StoredProperty = existing ?? {
    id: "tags",
    key: "tags",
    name: "Tags",
    type: { id: "multi-select", options: [], open: true },
    access: "editable",
    owner: "property-types",
  };
  const next = [...storedOptions(base.type)];
  for (const [tag, look] of looks) {
    const index = next.findIndex((o) => o.name.toLowerCase() === tag.toLowerCase());
    const previous = next[index];
    if (!previous) next.push({ id: tag, name: tag, ...(look && { look }) });
    else if (!previous.look && look) next[index] = { ...previous, look };
  }
  const merged: StoredProperty = { ...base, type: { ...base.type, options: next } };
  return existing
    ? properties.map((p) => (p === existing ? merged : p))
    : [...properties, merged];
}

/**
 * Reads properties.json (already parsed from text): version 3 as is, older
 * files migrated. Throws an Error with a user-readable message when the file
 * is not a properties file.
 */
export function migratePropertiesFile(raw: unknown): LoadedPropertyConfig {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Unrecognized library properties format.");
  if ("version" in raw && raw.version === 3) {
    const parsed = configSchema.safeParse(raw);
    if (!parsed.success)
      throw new Error("Invalid properties.json. Check the file before reopening the library.");
    return { config: parsed.data, legacy: false };
  }
  const legacy = legacyConfig.safeParse(raw);
  const version = "version" in raw ? raw.version : undefined;
  if (!legacy.success || (version !== 1 && version !== 2 && version !== undefined))
    throw new Error(
      "This library was saved by a different version of Nox (unknown properties.json version). Open it once in the matching release.",
    );
  const migrated = legacy.data.definitions.flatMap((def) => {
    const property = migrateDefinition(def);
    return property ? [property] : [];
  });
  const hidden = (legacy.data.hiddenOverviewTags ?? []).filter(
    (tag): tag is string => typeof tag === "string",
  );
  return {
    config: {
      version: 3,
      properties: applyCategories(migrated, legacy.data.categories),
      customTypes: [],
      hiddenOverviewTags: hidden,
      ...(legacy.data.migrated && { migrated: legacy.data.migrated }),
    },
    legacy: true,
  };
}

/** A fresh library's file: nothing saved yet. */
export const emptyPropertyConfig: PropertyConfig = {
  version: 3,
  properties: [],
  customTypes: [],
  hiddenOverviewTags: [],
};

/**
 * Merges two copies of properties.json after a Git conflict: keeps the local
 * settings, adds properties and options only the remote has, and refuses a
 * property whose type changed on both sides.
 */
export function mergePropertyConfigs(
  local: PropertyConfig,
  remote: PropertyConfig,
): PropertyConfig {
  const merged = new Map(local.properties.map((p) => [p.id, p]));
  for (const property of remote.properties) {
    const current = merged.get(property.id);
    if (!current) {
      merged.set(property.id, property);
      continue;
    }
    if (
      current.type.id !== property.type.id ||
      current.type.item !== property.type.item
    )
      throw new Error(
        `Conflicting types for property “${property.name}”. Resolve the type before syncing.`,
      );
    const localOptions = storedOptions(current.type);
    const ids = new Set(localOptions.map((option) => option.id));
    const names = new Set(localOptions.map((option) => option.name.trim().toLowerCase()));
    // Remote notes reference IDs. Disambiguate labels without orphaning their values.
    const extra = storedOptions(property.type).flatMap((option) => {
      if (ids.has(option.id)) return [];
      let name = option.name;
      for (let n = 2; names.has(name.trim().toLowerCase()); n++)
        name = `${option.name.trim()} (${n})`;
      ids.add(option.id);
      names.add(name.trim().toLowerCase());
      return [{ ...option, name }];
    });
    if (extra.length)
      merged.set(property.id, {
        ...current,
        type: { ...current.type, options: [...localOptions, ...extra] },
      });
  }
  const customTypes = new Map(local.customTypes.map((t) => [t.id, t]));
  for (const type of remote.customTypes)
    if (!customTypes.has(type.id)) customTypes.set(type.id, type);
  return {
    ...local,
    properties: [...merged.values()],
    customTypes: [...customTypes.values()],
    hiddenOverviewTags: [
      ...new Set([...local.hiddenOverviewTags, ...remote.hiddenOverviewTags]),
    ],
    ...((local.migrated || remote.migrated) && {
      migrated: [...new Set([...(local.migrated ?? []), ...(remote.migrated ?? [])])],
    }),
  };
}
