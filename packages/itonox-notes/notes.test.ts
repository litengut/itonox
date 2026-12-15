import { expect, test } from "vitest";
import { mergeAITags, needsIndex, newNote, withAIIndex } from "./notes";
import { withTags } from "@itonox/properties/model";

test("AI tags merge without re-adding removed suggestions", () => {
  const note = withTags(
    {
      ...newNote("markdown", "Plan"),
      markdown: "roadmap",
      properties: { "ai-suggested": ["planning"] },
    },
    ["work"],
  );
  expect(
    mergeAITags(note, ["Planning", "Roadmap", "work", "x".repeat(41)]),
  ).toEqual(["work", "roadmap"]);
});

test("an AI index is stored as properties and goes stale on edits", () => {
  const base = { ...newNote("markdown", "Plan"), markdown: "roadmap" };
  expect(needsIndex(base)).toBe(true);
  const indexed = withAIIndex(
    base,
    { summary: " S ", description: "D", terms: "" },
    ["planning"],
  );
  expect(indexed.properties).toMatchObject({
    summary: "S",
    description: "D",
    "ai-suggested": ["planning"],
  });
  expect(indexed.properties).not.toHaveProperty("terms");
  expect(needsIndex(indexed)).toBe(false);
  expect(needsIndex({ ...indexed, markdown: "changed" })).toBe(true);
});
