import { describe, expect, it } from "vitest";
import { assembleNote, isKind } from "@nox/core/notes";
import { queryPoints } from "@nox/query/points";
import { valuesMatching } from "@nox/query/tagQuery";
import { parseUnifiedQuery } from "@nox/query/unifiedQuery";
import { createTestCatalog } from "@nox/property-types/testing";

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
  const matches = (query: string, tags: string[] = []) =>
    parseUnifiedQuery(query, catalog, { legacy: true }).match(note, new Set(tags));
  try {
    expect(matches("EXAMPLE:canvas & !archived")).toBe(true);
    expect(matches("EXAMPLE:canvas & !archived", ["archived"])).toBe(false);
    expect(matches("#example:canvas")).toBe(false);
    expect(valuesMatching("example:canvas & work", catalog).tags).toEqual(["work"]);
  } finally {
    dispose();
  }
  expect(matches("example:canvas")).toBe(false);
});
