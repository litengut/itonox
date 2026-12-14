import {
  needsIndex,
  noteDateKey,
  noteDescription,
  noteSummary,
  type Note,
} from "@itonox/notes";
import { registerDerivedProperty } from "@itonox/tags/properties/model";
import type { PropertyDefinition, PropertyValue } from "@itonox/tags/properties/types";

/**
 * Where a note stands with the AI indexer, per the `needsIndex` rules:
 * - `indexed`: the stored AI data matches the note's current content.
 * - `stale`: AI data exists but the note changed since (or lacks a description).
 * - `pending`: never indexed and has content to index.
 * - `undefined`: never indexed and empty, so there is nothing to index.
 */
export type AIIndexStatus = "indexed" | "stale" | "pending";

export function aiIndexStatus(note: Note): AIIndexStatus | undefined {
  if (!needsIndex(note)) return note.ai ? "indexed" : undefined;
  return note.ai ? "stale" : "pending";
}

const computed = {
  builtIn: true,
  source: "computed",
  showOnCard: false,
  hideWhenEmpty: true,
} as const;

const properties: [PropertyDefinition, (note: Note) => PropertyValue | undefined][] = [
  [
    { ...computed, id: "ai-description", key: "ai-description", name: "AI description", type: "text", icon: "Idea" },
    // Kept while stale so it does not flicker during edits.
    noteDescription,
  ],
  [
    { ...computed, id: "ai-summary", key: "ai-summary", name: "AI summary", type: "text", icon: "Idea" },
    // Only while fresh.
    noteSummary,
  ],
  [
    { ...computed, id: "ai-indexed", key: "ai-indexed", name: "AI indexed", type: "date", icon: "Calendar" },
    (note) => (note.ai?.indexedAt ? noteDateKey(note.ai.indexedAt) : undefined),
  ],
  [
    {
      ...computed,
      id: "ai-status",
      key: "ai-status",
      name: "AI status",
      type: "select",
      icon: "Search",
      options: [
        { id: "indexed", name: "Indexed", color: "emerald-500" },
        { id: "stale", name: "Outdated", color: "amber-500" },
        { id: "pending", name: "Not indexed", color: "gray-400" },
      ],
    },
    aiIndexStatus,
  ],
];

/** Registers the AI computed properties; returns a function that removes them. */
export function registerAIProperties(): () => void {
  const disposers = properties.map(([def, read]) => registerDerivedProperty(def, read));
  return () => {
    for (const dispose of disposers.reverse()) dispose();
  };
}
