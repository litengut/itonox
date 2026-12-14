import { expect, test } from "vitest";
import { builtIns } from "@itonox/tags/properties/model";
import type { PropertyDefinition } from "@itonox/tags/properties/types";
import { cardLayout } from "./cardLayout";

const custom: PropertyDefinition = { id: "p1", key: "status", name: "Status", type: "text", showOnCard: true };
const derived = {
  id: "ai-status", key: "ai-status", name: "AI status", type: "select",
  builtIn: true, source: "computed", showOnCard: true,
} as PropertyDefinition;
const description = { ...derived, id: "ai-description", key: "ai-description", type: "text" } as PropertyDefinition;

test("default catalog shows tags and Modified", () => {
  const layout = cardLayout(builtIns);
  expect(layout.tags).toBe(true);
  expect(layout.dates).toEqual(["modified"]);
  expect(layout.badges).toEqual([]);
});

test("dates keep display order whatever the catalog order", () => {
  const defs = [...builtIns].reverse().map((def) => ({ ...def, showOnCard: true }));
  expect(cardLayout(defs).dates).toEqual(["created", "modified", "opened"]);
});

test("custom and derived properties become badges, AI description does not", () => {
  const layout = cardLayout([...builtIns, custom, derived, description]);
  expect(layout.badges.map((def) => def.id)).toEqual(["p1", "ai-status"]);
  expect(layout.badges[1]).toBe(derived);
  expect(derived.builtIn).toBe(true);
});
