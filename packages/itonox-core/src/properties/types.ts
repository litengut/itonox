import type { Component } from "solid-js";
import type { ZodType } from "zod";
import type { IconNode } from "@itonox/ui/Icon";
import type { ConflictInfo, Note, NoteKind } from "../notes/types";

export type Scalar = string | number | boolean;
export type Json = null | Scalar | Json[] | { [key: string]: Json };
export type PropertyValue = Scalar | Scalar[] | Json;
export type PropertyId = string;
export type PropertyValues = Record<PropertyId, PropertyValue>;

/**
 * Type id → its settings. Empty in core: every type, the built-in ones
 * included, is added by the package that defines it.
 */
export interface PropertyTypeConfigs {}
export type PropertyTypeId = keyof PropertyTypeConfigs & string;

export type CustomPropertyTypeId = `custom:${string}`;

/**
 * A property's type: the type id plus that type's settings, e.g.
 * `{ id: "select"; options: PropertyOption[] }`, or a user-made `custom:…` type.
 */
export type PropertyType =
  | {
      [K in PropertyTypeId]: { id: K } & PropertyTypeConfigs[K];
    }[PropertyTypeId]
  | { id: CustomPropertyTypeId };

/** Stored in properties.json; registered as a type when the library loads. */
export type CustomPropertyType = {
  id: CustomPropertyTypeId;
  name: string; // "Priority"
  icon?: string;
  /** The type it is built on, with its settings fixed: { id: "select", options: [...] }. */
  base: PropertyType;
};

export type PropertyOption = {
  id: string;
  name: string;
  /**
   * How the option looks (a tag's color and icon today). Opaque to core:
   * the property's renderer reads it, and writes it through `onLookChange`.
   */
  look?: Json;
};

export type PropertyRenderProps = {
  note: Note;
  property: Property;
  value: PropertyValue | undefined;
  /** Saves an option's look (choice types); set only when the user may edit the property. */
  onLookChange?: (optionId: string, look: Json | undefined) => void;
  /** Where it is shown; the renderer picks its density. */
  place: "card" | "panel" | "inline";
  /** Set only when the property is editable. */
  onChange?: (value: PropertyValue | undefined) => void;
};

export type Property = {
  id: PropertyId;
  name: string;
  /** Stable query name; survives renames. */
  key: string;
  /** Which type, with that type's settings (options of a select…). */
  type: PropertyType;
  /**
   * The component that shows (and, when editable, edits) a value. Gets the
   * property's type, so a property can pick or wrap a renderer. Defaults to
   * the registered type's renderer.
   */
  render: (type: PropertyType) => Component<PropertyRenderProps>;
  /**
   * - "editable": shown and edited by the user;
   * - "readonly": shown, written only by its owner;
   * - "hidden":   never shown, written only by its owner, still matched by
   *               queries that name its key.
   */
  access: "editable" | "readonly" | "hidden";
  /** Who defines it and (for readonly/hidden) writes it: "user", "core", or an extension id. */
  owner: string;
  /** Icon name, shown next to the name in the panel, settings and filters. */
  icon?: string;
};

/** What a type knows how to do. Registered on `points.propertyTypes`. */
export type PropertyTypeSpec<
  K extends string = PropertyTypeId,
  C extends object = {},
> = {
  id: K;
  /** The type's settings as a zod schema: gives the TS type and validates properties.json. */
  config: ZodType<C>;
  label: string; // "Multi-select"
  icon: IconNode;
  /** Validate/coerce an untrusted value (disk, agent, sync); undefined = invalid. */
  parse(raw: unknown, type: { id: K } & C): PropertyValue | undefined;
  toText(value: PropertyValue, type: { id: K } & C): string;
  isEmpty?: (value: PropertyValue) => boolean;
  /** Sorting, and `>` / `<` for whoever compares. */
  compare?: (a: PropertyValue, b: PropertyValue) => number;
  /** Convert a value when a property changes to this type; undefined drops it. */
  convert?: (
    value: PropertyValue,
    from: PropertyType,
  ) => PropertyValue | undefined;
  /** Can a user create a property of this type in Settings? (json: no) */
  userCreatable: boolean;
  /** The default renderer (`Property.render` falls back to it). */
  render: Component<PropertyRenderProps>;
};

/** The settings type of a spec. */
export type ConfigOf<B> = B extends PropertyTypeSpec<string, infer C> ? C : never;

/**
 * A spec with its id and settings erased, for registries and lookups.
 * `parse` and `toText` are methods (bivariant) so any concrete spec fits.
 */
export type AnyPropertyTypeSpec = PropertyTypeSpec<string, object>;

export type PropertyContribution =
  /** Stored: the definition is registered, values live on notes. */
  | {
      property: Omit<Property, "owner" | "render"> &
        Partial<Pick<Property, "render">>;
      stored: true;
    }
  /** Derived: computed from the note (or from outside it, e.g. spaces). */
  | {
      property: Omit<Property, "owner" | "render" | "access"> &
        Partial<Pick<Property, "render">> & { access?: "readonly" | "hidden" };
      read: (note: Note) => PropertyValue | undefined;
    };

/** The catalog as everything reads it. */
export type PropertyEntry = {
  property: Property;
  read?: (note: Note) => PropertyValue | undefined; // set for derived ones
};

/** The catalog as everything reads it. */
export type PropertyCatalog = {
  all: () => readonly PropertyEntry[];
  /** Without hidden ones: what the panel, cards, settings and suggestions list. */
  visible: () => readonly PropertyEntry[];
  get: (id: PropertyId) => PropertyEntry | undefined;
  resolve: (idKeyOrName: string) => PropertyEntry | undefined;
  read: <Id extends string>(note: Note, id: Id) => ValueOf<Id> | undefined;
  /** User-defined properties only; core- and extension-owned ones refuse. */
  define: (property: Pick<Property, "name" | "type">) => Property;
  /** Rename, change type (converts values). */
  redefine: (property: Property) => void;
  remove: (id: PropertyId) => void;
  addOption: (id: PropertyId, name: string) => PropertyOption;
};

/** Property id → value type. Core and extensions augment it. */
export interface PropertyTypes {
  title: string;
  kind: NoteKind;
  created: number;
  modified: number;
  tags: string[];
  path: string;
  conflict: ConflictInfo;
  template: boolean;
}

export type ValueOf<Id extends string> = Id extends keyof PropertyTypes
  ? PropertyTypes[Id]
  : PropertyValue;
