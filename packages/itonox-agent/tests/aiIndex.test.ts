import { expect, test } from "vitest";
import { points } from "@itonox/core/extensions";
import { assembleNote } from "@itonox/core/notes";
import { testNote } from "@itonox/core/testing";
import {
  indexStatus,
  mergeAITags,
  migrateNestedAITags,
  needsIndex,
  withAIIndex,
} from "../src/aiIndex";
import { withTags } from "@itonox/query/tags";

const textKind = {
  kind: "markdown" as const,
  label: "Markdown",
  untitled: "Untitled note",
  icon: [],
  create: () => ({ text: "" }),
  parse: () => ({ text: "" }),
  text: (data: { text: string }) => data.text,
  view: () => null,
};
points.noteKinds.register(textKind);

const plan = (extra: Record<string, never> = {}) =>
  testNote("plan", { kind: "markdown", title: "Plan", properties: extra }, { text: "roadmap" });

test("AI tags merge without re-adding removed suggestions", () => {
  const note = withTags(
    testNote("plan", { kind: "markdown", title: "Plan", properties: { "ai-suggested": ["planning"] } }, { text: "roadmap" }),
    ["work"],
  );
  expect(mergeAITags(note, ["Planning", "Roadmap", "work", "x".repeat(41)])).toEqual(["work", "roadmap"]);
});

test("AI splits nested suggestions and remembers the individual tags", () => {
  const note = withTags(plan(), ["personal/work"]);
  const suggestions = ["Mathematics / Analysis", "analysis"];
  expect(mergeAITags(note, suggestions)).toEqual(["personal/work", "mathematics", "analysis"]);

  const indexed = withAIIndex(note, { summary: "", description: "", terms: "" }, suggestions);
  expect(mergeAITags(indexed, ["analysis", "mathematics"])).toEqual(["personal/work"]);
});

test("an AI index is stored as properties and goes stale on edits", () => {
  const base = plan();
  expect(needsIndex(base)).toBe(true);
  const indexed = withAIIndex(base, { summary: " S ", description: "D", terms: "" }, ["planning"]);
  expect(indexed.properties).toMatchObject({ summary: "S", description: "D", "ai-suggested": ["planning"] });
  expect(indexed.properties).not.toHaveProperty("terms");
  expect(needsIndex(indexed)).toBe(false);
  expect(
    needsIndex(assembleNote(indexed.id, indexed.properties, { text: "changed" })),
  ).toBe(true);
});

test("notes with no-ai-index are excluded from AI indexing", () => {
  const excluded = testNote(
    "ig-1",
    { kind: "markdown", title: "Saved Reel", properties: { "no-ai-index": true } },
    { text: "Some Instagram caption" },
  );
  expect(needsIndex(excluded)).toBe(false);
  expect(indexStatus(excluded)).toBeUndefined();
});

test("migration splits only recorded AI tags and preserves removed suggestions", () => {
  const note = withTags(plan(), ["personal/work", "mathematics/analysis", "Analysis"]);
  const migrated = migrateNestedAITags({
    ...note,
    properties: {
      ...note.properties,
      "ai-suggested": ["mathematics/analysis", "removed/topic"],
    },
  });
  expect(migrated.properties.tags).toEqual(["personal/work", "mathematics", "Analysis"]);
  expect(migrated.properties["ai-suggested"]).toEqual(["mathematics", "analysis", "removed", "topic"]);
  expect(mergeAITags(migrated, ["removed", "topic"])).toEqual(migrated.properties.tags);
  expect(migrateNestedAITags(migrated)).toBe(migrated);
  expect(migrateNestedAITags(note)).toBe(note);
});
