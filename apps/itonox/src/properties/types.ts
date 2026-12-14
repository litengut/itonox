import type { TagColor, TagIcon } from "../sidebarModel";
import type { DataTagDisplay } from "../tags/dataTags";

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
export type PropertyDefinition = {
  id: string;
  /** Stable query name, also accepted after a display name change. */
  key: string;
  name: string;
  type: PropertyType;
  itemType?: ScalarType;
  options?: PropertyOption[];
  icon?: TagIcon;
  display?: DataTagDisplay;
  folder?: boolean;
  showOnCard?: boolean;
  hideWhenEmpty?: boolean;
  builtIn?: boolean;
};
