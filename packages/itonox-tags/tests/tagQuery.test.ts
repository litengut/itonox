import { describe, expect, it } from "vitest";
import {
  isCreatedTag,
  normalizeTag,
  tagsMatching,
  parseTagQuery,
} from "../src/tagQuery";

describe("created tags", () => {
  it("recognizes created: tags", () => {
    expect(normalizeTag("Created:2026-12-09")).toBe("created:2026-12-09");
    expect(isCreatedTag("created:2026-12-09")).toBe(true);
    expect(isCreatedTag("modified:today")).toBe(false);
  });
});

describe("tagsMatching", () => {
  it("adds the fewest query terms a new note needs", () => {
    expect(tagsMatching("onenote", ["mathe", "integrale"])).toEqual([
      "mathe",
      "integrale",
      "onenote",
    ]);
    expect(tagsMatching("a | b", ["x"])).toEqual(["x", "a"]);
    expect(tagsMatching("a & !b", ["x"])).toEqual(["x", "a"]);
    expect(tagsMatching("a", ["a"])).toEqual(["a"]);
  });
  it("keeps the branch tags when nothing can match", () => {
    expect(tagsMatching("!x", ["x"])).toEqual(["x"]);
  });
});
