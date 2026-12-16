import { indexStatus } from "@itonox/agent/aiIndex";
import type { PropertyContribution } from "@itonox/core/properties";

/** Written by the AI indexer; plain text the user can correct. */
const indexed = [
  ["summary", "Summary"],
  ["description", "Description"],
  ["terms", "Search terms"],
] as const;

/** The AI index as properties: three text fields and the index status. */
export const agentProperties: readonly PropertyContribution[] = [
  ...indexed.map(
    ([id, name]): PropertyContribution => ({
      property: {
        id,
        key: id,
        name,
        type: { id: "text" },
        access: "editable",
        icon: "Idea",
        hideWhenEmpty: true,
      },
      stored: true,
    }),
  ),
  {
    property: {
      id: "no-ai-index",
      key: "no-ai-index",
      name: "No AI index",
      type: { id: "checkbox" },
      access: "editable",
      icon: "Idea",
      hideWhenEmpty: true,
    },
    stored: true,
  },
  {
    property: {
      id: "ai-status",
      key: "ai-status",
      name: "AI status",
      type: {
        id: "select",
        options: [
          { id: "indexed", name: "Indexed", look: { color: "emerald-500" } },
          { id: "stale", name: "Outdated", look: { color: "amber-500" } },
          { id: "pending", name: "Not indexed", look: { color: "gray-400" } },
        ],
      },
      hideWhenEmpty: true,
    },
    read: indexStatus,
  },
];
