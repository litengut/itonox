import { describe, expect, it } from "vitest";
import type { OneNoteLink } from "../onenote/types";
import {
  buildParentTree,
  mergeParents,
  oneNoteParents,
  type ParentEntry,
} from "./tagParents";
import type { TagTreeNode } from "./tagTree";

const link = (notebookName: string, groupPath: string[], sectionName: string) =>
  ({ notebookName, groupPath, sectionName }) as OneNoteLink;

const entry = (item: string, tags: string[], home?: string): ParentEntry<string> => ({
  item,
  tags: new Set(tags),
  home,
});

function shape(nodes: TagTreeNode<string>[]): Record<string, unknown> {
  return Object.fromEntries(
    nodes.map((node) => [
      node.tag,
      node.children.length
        ? { ...shape(node.children), ...(node.items.length && { _: node.items }) }
        : node.items,
    ]),
  );
}

describe("oneNoteParents", () => {
  it("nests sections in groups in notebooks", () => {
    const parents = oneNoteParents([
      link("ALK", ["Bib"], "Orga"),
      link("ALK", [], "Willkommen"),
      link("MUN", [], "Willkommen"),
      undefined,
    ]);
    expect(Object.fromEntries(parents)).toEqual({
      bib: ["alk"],
      orga: ["bib"],
      willkommen: ["alk", "mun"],
    });
  });
});

describe("buildParentTree", () => {
  const parents = mergeParents(
    oneNoteParents([
      link("ALK", ["Bib"], "Orga"),
      link("ALK", [], "Willkommen"),
      link("MUN", [], "Willkommen"),
    ]),
  );

  it("places notes like their OneNote location", () => {
    const { tree, rest } = buildParentTree(
      [
        entry("page", ["onenote", "alk", "bib", "orga", "kursnotizen"], "orga"),
        // An unlinked copy without its group tag still lands in the group.
        entry("copy", ["onenote", "alk", "orga"]),
        entry("hello", ["onenote", "mun", "willkommen"]),
        entry("loose", ["onenote", "alk"]),
        entry("other", ["onenote", "quick-notes"]),
      ],
      parents,
      new Set(["onenote"]),
    );
    expect(shape(tree.children)).toEqual({
      alk: { bib: { orga: ["page", "copy"] }, _: ["loose"] },
      mun: { willkommen: ["hello"] },
    });
    expect(rest.map(({ item }) => item)).toEqual(["other"]);
  });

  it("puts an unlinked note with two sections in both", () => {
    const { tree } = buildParentTree(
      [entry("both", ["alk", "orga", "willkommen"])],
      parents,
    );
    expect(shape(tree.children)).toEqual({
      alk: { bib: { orga: ["both"] }, willkommen: ["both"] },
    });
  });

  it("starts below the query's own tags and skips non-folder tags", () => {
    const { tree } = buildParentTree(
      [entry("page", ["alk", "bib", "orga"])],
      parents,
      new Set(["alk"]),
      new Set(["bib"]),
    );
    expect(shape(tree.children)).toEqual({ orga: ["page"] });
  });

  it("survives a parent cycle", () => {
    const cyclic = new Map([
      ["a", ["b"]],
      ["b", ["a"]],
    ]);
    const { tree } = buildParentTree([entry("x", ["a"])], cyclic);
    expect(shape(tree.children)).toEqual({ b: { a: ["x"] } });
  });
});
