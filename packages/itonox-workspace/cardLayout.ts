import type { PropertyDefinition } from "@itonox/tags/properties/types";

/** Built-in dates a card can show, in display order. */
export const cardDateIds = ["created", "modified", "opened"] as const;
export type CardDateId = (typeof cardDateIds)[number];

// Definitions a card renders in their own place rather than as badges: the
// tags row, the dates row, and the AI description line.
const placed = new Set<string>(["tags", ...cardDateIds, "ai-description"]);

export type CardLayout = {
  tags: boolean;
  dates: CardDateId[];
  /** Definitions for the property badges row, in catalog order. */
  badges: PropertyDefinition[];
};

/**
 * What a note card shows, from the property catalog. Custom properties and
 * read-only derived built-ins (computed, managed or virtual) both render as
 * badges when `showOnCard` is set.
 */
export function cardLayout(defs: readonly PropertyDefinition[]): CardLayout {
  const shown = new Set(defs.filter((def) => def.showOnCard).map((def) => def.id));
  return {
    tags: shown.has("tags"),
    dates: cardDateIds.filter((id) => shown.has(id)),
    badges: defs.filter((def) => !placed.has(def.id) && def.showOnCard),
  };
}
