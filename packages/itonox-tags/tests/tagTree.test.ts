import { describe, expect, it } from "vitest";
import { buildTagTree, ownedTags, type TagTreeNode } from "../src/tagTree";

const page = (title: string, ...tags: string[]) => ({ item: title, tags });

function shape(nodes: TagTreeNode<string>[]): unknown {
  return Object.fromEntries(
    nodes.map((node) => [
      node.tag,
      node.children.length
        ? {
            ...(shape(node.children) as object),
            ...(node.items.length && { _: node.items }),
          }
        : node.items,
    ]),
  );
}

describe("buildTagTree", () => {
  it("rebuilds notebook -> group -> section from flat tags", () => {
    const pages = [
      page("Integral", "onenote", "mathe", "maximilian", "eva"),
      page("Ableitung", "onenote", "mathe", "maximilian", "handouts"),
      page("Notiz", "onenote", "mathe", "maximilian", "handouts"),
      page("FAQ", "onenote", "mathe", "willkommen"),
      page("Start", "onenote", "mun", "willkommen"),
      page("Resolution", "onenote", "mun", "committees"),
    ];
    const facets = new Set(pages.flatMap(({ tags }) => tags));
    facets.delete("onenote");
    const tree = buildTagTree(pages, facets);
    // "willkommen" exists in both notebooks, so it is nested in each one
    // instead of becoming a top-level branch.
    expect(shape(tree.children)).toEqual({
      mathe: {
        maximilian: { eva: ["Integral"], handouts: ["Ableitung", "Notiz"] },
        willkommen: ["FAQ"],
      },
      mun: { committees: ["Resolution"], willkommen: ["Start"] },
    });
    expect(tree.items).toEqual([]);
  });

  it("keeps a single-section notebook as a chain using tag order", () => {
    const tree = buildTagTree(
      [page("Only", "onenote", "notebook", "section")],
      new Set(["notebook", "section"]),
    );
    expect(shape(tree.children)).toEqual({ notebook: { section: ["Only"] } });
  });

  it("lists notes that no branch covers at their level", () => {
    const tree = buildTagTree(
      [page("A", "x", "y"), page("B", "x"), page("C")],
      new Set(["x", "y"]),
    );
    expect(tree.items).toEqual(["C"]);
    expect(tree.children[0]!.items).toEqual(["B"]);
    expect(tree.children[0]!.children[0]!.items).toEqual(["A"]);
  });
});

describe("ownedTags", () => {
  it("keeps tags that are mostly on query results", () => {
    const all = [
      { tags: ["onenote", "mathe", "willkommen", "created:2026-12-09"] },
      { tags: ["onenote", "mathe", "created:2026-12-09"] },
      { tags: ["mathe"] },
      { tags: ["personal", "created:2026-12-09"] },
      { tags: ["created:2026-12-09"] },
      { tags: ["created:2026-12-09"] },
    ];
    // "mathe" is on one note outside (2 of 3 inside); the date is mostly
    // outside; the query's own tag is excluded.
    expect(ownedTags(all, (index) => index < 2, new Set(["onenote"]))).toEqual(
      new Set(["mathe", "willkommen"]),
    );
  });
});
