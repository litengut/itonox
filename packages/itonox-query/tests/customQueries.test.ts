import { describe, expect, it } from "vitest";
import { searchCustomQueries, type CustomQuery } from "../src/customQueries";

const query: CustomQuery = {
  folder: { id: "example", name: "Reading list", expression: "source:books", layout: { as: "list" } },
  aliases: ["Bookshelf"],
  component: () => null,
};

describe("custom query search", () => {
  it("finds an unsaved component by partial name without requiring a tree builder", () => {
    const matches = searchCustomQueries("read", [query], []);
    expect(matches).toMatchObject([{ folder: query.folder, saved: false, exact: false }]);
    expect(searchCustomQueries(" ", [query], [])).toEqual([]);
  });

  it("resolves aliases and the original name to the existing renamed folder", () => {
    const saved = { ...query.folder, id: "legacy", name: "My library" };
    for (const input of ["Reading List", " bookshelf ", "My library", "source:books"]) {
      const matches = searchCustomQueries(input, [query], [saved]);
      expect(matches).toMatchObject([{ folder: saved, saved: true, exact: true }]);
    }
  });
});
