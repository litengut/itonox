import { describe, expect, it } from "vitest";
import { valuesMatching } from "@itonox/query/tagQuery";
import { createTestCatalog } from "@itonox/property-types/testing";

const { catalog } = createTestCatalog();

describe("valuesMatching", () => {
  const tags = (expression: string, base: string[]) =>
    valuesMatching(expression, catalog, { tags: base }).tags;
  it("adds the fewest query terms a new note needs", () => {
    expect(tags("onenote", ["mathe", "integrale"])).toEqual([
      "mathe",
      "integrale",
      "onenote",
    ]);
    expect(tags("a | b", ["x"])).toEqual(["x", "a"]);
    expect(tags("a & !b", ["x"])).toEqual(["x", "a"]);
    expect(tags("a", ["a"])).toEqual(["a"]);
    expect(tags("tags:work", [])).toEqual(["work"]);
  });
  it("keeps the branch tags when nothing can match", () => {
    expect(tags("!x", ["x"])).toEqual(["x"]);
  });
});
