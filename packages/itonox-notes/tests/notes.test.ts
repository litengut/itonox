import { expect, test } from "vitest";
import { mergeAITags, newNote } from "../src/notes";

test("AI tags merge without re-adding removed suggestions", () => {
  const note = {
    ...newNote("markdown", "Plan"),
    markdown: "roadmap",
    tags: ["work"],
    ai: { fingerprint: "x", terms: "", tags: ["planning"] },
  };
  expect(
    mergeAITags(note, ["Planning", "Roadmap", "work", "onenote/x"]),
  ).toEqual(["work", "roadmap"]);
});
