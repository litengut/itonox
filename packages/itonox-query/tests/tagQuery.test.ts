import { describe, expect, it } from "vitest";
import { assembleNote, isKind } from "@itonox/core/notes";
import { queryPoints } from "@itonox/query/points";
import { parseTagQuery, valuesMatching } from "@itonox/query/tagQuery";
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

it("composes extension operators, preserves explicit tags and unregisters cleanly", () => {
  const note = assembleNote("n1", { kind: "canvas", title: "", created: 0, modified: 0 }, {});
  const dispose = queryPoints.operators.register({
    prefix: "example",
    description: "Example operator",
    suggest: () => ["canvas"],
    match: (item, arg) => arg.toLowerCase() === "canvas" && isKind(item, "canvas"),
  });
  try {
    const query = parseTagQuery("EXAMPLE:canvas & !archived", catalog);
    expect(query.match?.(new Set(), note)).toBe(true);
    expect(query.match?.(new Set(["archived"]), note)).toBe(false);
    expect(parseTagQuery("#example:canvas", catalog).match?.(new Set(), note)).toBe(false);
    expect(valuesMatching("example:canvas & work", catalog).tags).toEqual(["work"]);
  } finally {
    dispose();
  }
  expect(parseTagQuery("example:canvas", catalog).match?.(new Set(), note)).toBe(false);
});
