import { describe, expect, it } from "vitest";
import { assembleNote, type Note } from "@itonox/core/notes";
import { buildGraph } from "../src/graph";
import { backlinksOf, buildLinkIndex, extractWikiLinks } from "../src/links";

const note = (id: string, title: string, text?: string): Note =>
  assembleNote(
    id,
    { kind: text === undefined ? "canvas" : "markdown", title } as Note["properties"],
    text === undefined ? {} : { text },
  );

describe("extractWikiLinks", () => {
  it("finds links and aliases", () => {
    expect(
      extractWikiLinks("see [[Alpha]] and [[ Beta |the b]]").map((link) => [
        link.title,
        link.alias,
      ]),
    ).toEqual([
      ["Alpha", undefined],
      ["Beta", "the b"],
    ]);
  });

  it("ignores links in code", () => {
    const text = "`[[a]]` x ``[[b]]``\n```\n[[c]]\n```\n~~~~\n[[d]]\n~~~~\n[[e]]";
    expect(extractWikiLinks(text).map((link) => link.title)).toEqual(["e"]);
  });

  it("keeps offsets into the original text", () => {
    const text = "`x` [[Alpha]]";
    const [link] = extractWikiLinks(text);
    expect(text.slice(link!.from, link!.to)).toBe("[[Alpha]]");
  });
});

describe("buildLinkIndex", () => {
  it("resolves titles case-insensitively to the first match", () => {
    const notes = [
      note("a", "Alpha", "[[beta]] [[Missing]] [[Alpha]]"),
      note("b", "Beta", "[[ALPHA]]"),
      note("b2", "beta", ""),
    ];
    const index = buildLinkIndex(notes);
    expect([...index.outgoing.get("a")!]).toEqual(["b"]);
    expect([...index.incoming.get("a")!]).toEqual(["b"]);
    expect([...index.unresolved.get("a")!]).toEqual(["Missing"]);
    expect(index.incoming.has("b2")).toBe(false);
  });
});

describe("backlinksOf", () => {
  it("lists linking notes with the line around each link", () => {
    const notes = [
      note("a", "Alpha", "intro\nabout [[Target|the target]] here [[Target]]\n[[Target]]"),
      note("t", "Target", "[[Target]]"),
      note("c", "Canvas"),
    ];
    const [backlink, ...rest] = backlinksOf(notes, "t");
    expect(rest).toEqual([]);
    expect(backlink!.source.id).toBe("a");
    expect(backlink!.mentions).toEqual([
      { line: 2, before: "about ", label: "the target", after: " here [[Target]]" },
      { line: 3, before: "", label: "Target", after: "" },
    ]);
  });
});

describe("buildGraph", () => {
  const notes = [
    note("a", "Alpha", "[[Beta]] [[Ghost]]"),
    note("b", "Beta", "[[Alpha]]"),
    note("c", "Lonely", ""),
  ];

  it("joins links both ways into one edge", () => {
    const graph = buildGraph(notes, { orphans: true, unresolved: false });
    expect(graph.edges).toEqual([{ source: "a", target: "b" }]);
    expect(graph.nodes.map((node) => node.id)).toEqual(["a", "b", "c"]);
  });

  it("hides orphans and shows unresolved links on request", () => {
    const graph = buildGraph(notes, { orphans: false, unresolved: true });
    expect(graph.nodes.map((node) => node.id)).toEqual(["a", "b", "unresolved:ghost"]);
    expect(graph.nodes.find((node) => node.id === "a")!.degree).toBe(2);
  });
});
