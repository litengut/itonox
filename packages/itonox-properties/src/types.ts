import type { TagColor, TagIcon } from "@itonox/properties/sidebarModel";

export type ScalarType = "text" | "number" | "date" | "checkbox" | "url";
export type PropertyType = ScalarType | "select" | "multi-select" | "array" | "automatic";
export type Scalar = string | number | boolean;
export type PropertyValue = Scalar | Scalar[];
export type PropertyValues = Record<string, PropertyValue>;
export type PropertyOption = {
  id: string;
  name: string;
  color?: TagColor;
  icon?: TagIcon;
};
/**
 * Where a read-only, runtime-registered property gets its value:
 * - computed: derived from the note's own content or metadata;
 * - managed: owned and written by another feature (not by property edits);
 * - virtual: has no stored value at all (e.g. looked up elsewhere).
 */
export type PropertySource = "computed" | "managed" | "virtual";
export type PropertyDefinition = {
  id: string;
  /** Stable query name, also accepted after a display name change. */
  key: string;
  name: string;
  type: PropertyType;
  itemType?: ScalarType;
  options?: PropertyOption[];
  icon?: TagIcon;
  showOnCard?: boolean;
  hideWhenEmpty?: boolean;
  builtIn?: boolean;
  /**
   * Set on derived properties registered at runtime with
   * `registerDerivedProperty`. They are read-only and never persisted.
   */
  source?: PropertySource;
};
