import { describe, expect, it } from "vitest";
import type { Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/properties/tagQuery";
import { walkTagTree } from "@itonox/properties/tagTree";
import { readTags } from "@itonox/properties/model";
import {
  groupedView,
  queryTree,
  queryView,
  structuralTags,
  type FolderOverrides,
  type IndexedNote,
} from "../src/model";
import type { TreeDecorator } from "../src/treeDecorators";

function note(id: string, tags: string[]): Note {
  return {
    id,
    title: id,
    kind: "markdown",
    updated: Date.now(),
    creationDate: "2026-12-09",
    markdown: "",
    properties: { tags },
    elements: [],
    files: {},
  };
}

function index(notes: Note[]): IndexedNote[] {
  const structure = structuralTags(notes);
  return notes.map((item, i) => {
    const order = [...new Set(readTags(item).map(normalizeTag))];
    return { item, order, structure: structure(i, order), tags: new Set(order) };
  });
}

function branchTags(
  notes: Note[],
  expression: string,
  folders?: FolderOverrides,
) {
  const { tree } = queryTree(index(notes), expression, folders);
  const tags: string[] = [];
  walkTagTree(tree.children, (node) => tags.push(node.tag));
  return tags;
}

describe("queryTree", () => {
  it("lists a source's pages in its decorator's order", () => {
    const decorator: TreeDecorator = {
      id: "sync",
      order: {
        owns: (item) => readTags(item).includes("synced"),
        compare: (a, b) => (a.creationDate ?? "").localeCompare(b.creationDate ?? ""),
      },
    };
    const page = (id: string, creationDate: string): Note => ({
      ...note(id, ["synced"]),
      creationDate,
    });
    const notes = [page("new", "2026-12-01"), page("old", "2025-01-01"), page("mid", "2026-03-01")];
    const { tree } = queryTree(index(notes), "synced", undefined, undefined, [decorator]);
    expect(tree.items.map((item) => item.id)).toEqual(["old", "mid", "new"]);
    // Without the decorator they keep their order.
    expect(queryTree(index(notes), "synced", undefined, undefined, []).tree.items.map((item) => item.id)).toEqual([
      "new",
      "old",
      "mid",
    ]);
  });

  it("never turns automatic date and time tags into folders", () => {
    const notes = [
      note("a", ["onenote", "school", "math"]),
      note("b", ["onenote", "school", "math"]),
      note("c", ["onenote", "school", "notes"]),
      note("d", ["onenote", "home"]),
    ];
    const tags = branchTags(notes, "onenote");
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) {
      expect(tag).not.toMatch(/^(date|modified|opened):/);
    }
  });

  it("drops tags set to never be a folder out of the tree", () => {
    const notes = [
      note("a", ["onenote", "mun-ag-notizbuch", "physics", "kinematics"]),
      note("b", ["personal"]),
    ];
    expect(branchTags(notes, "onenote")).toEqual([
      "mun-ag-notizbuch",
      "physics",
      "kinematics",
    ]);
    expect(
      branchTags(notes, "onenote", {
        always: new Set(),
        never: new Set(["physics"]),
      }),
    ).toEqual(["mun-ag-notizbuch", "kinematics"]);
  });

  it("forces tags set to always be a folder into the tree", () => {
    const aiNote: Note = {
      ...note("a", ["onenote", "school", "topic"]),
      ai: {
        fingerprint: "f",
        terms: "",
        summary: "",
        description: "",
        tags: ["topic"],
        indexedAt: Date.now(),
      },
    };
    const notes = [aiNote, note("b", ["other"])];
    expect(branchTags(notes, "onenote")).not.toContain("topic");
    expect(
      branchTags(notes, "onenote", {
        always: new Set(["topic"]),
        never: new Set(),
      }),
    ).toContain("topic");
  });
});

describe("queryView", () => {
  // A source that places its pages by their own path, not by tags.
  const decorator: TreeDecorator = {
    id: "sync",
    path: (item) => {
      const where = (item as Note & { where?: string[] }).where;
      return where?.map((label, depth) => ({
        key: where.slice(0, depth + 1).join("/"),
        label,
        icon: [],
        drop: () => {},
      }));
    },
  };
  const synced = (id: string, ...where: string[]) => ({ ...note(id, ["synced"]), where }) as Note;

  it("places a source's notes by its path, with the source's looks", () => {
    const notes = index([synced("a", "Mathe", "Integrale"), synced("b", "Mathe", "Ableitung"), note("c", ["synced", "x"])]);
    const view = queryView(notes, "synced", undefined, true, undefined, [decorator]);
    const [mathe] = view.tree.children;
    expect(view.looks.get(mathe!.key)?.label).toBe("Mathe");
    expect(mathe!.children.map((node) => view.looks.get(node.key)?.label)).toEqual(["Ableitung", "Integrale"]);
    expect(mathe!.children[1]!.items.map((item) => item.id)).toEqual(["a"]);
    expect(view.looks.get(mathe!.children[1]!.key)?.drop).toBeTypeOf("function");
  });

  it("skips looks for list queries", () => {
    const notes = index([synced("a", "Mathe", "Integrale")]);
    expect(queryView(notes, "synced", undefined, false, undefined, [decorator]).looks.size).toBe(0);
  });
});

describe("groupedView", () => {
  it("groups a saved query's results by a property", () => {
    const def = {
      id: "p-stage",
      key: "stage",
      name: "Stage",
      type: "select" as const,
      options: [
        { id: "s1", name: "Draft" },
        { id: "s2", name: "Done" },
      ],
    };
    const a = { ...note("a", ["work"]), properties: { tags: ["work"], "p-stage": "s2" } };
    const b = { ...note("b", ["work"]), properties: { tags: ["work"], "p-stage": "s1" } };
    const c = note("c", ["work"]);
    const view = groupedView(index([a, b, c, note("d", ["home"])]), "work", def);
    expect(view.results.map(({ item }) => item.id)).toEqual(["a", "b", "c"]);
    expect(
      view.tree.children.map((node) => [
        view.looks.get(node.key)?.label,
        view.looks.get(node.key)?.initial,
        node.items.map(({ id }) => id),
      ]),
    ).toEqual([
      ["Draft", { "p-stage": "s1" }, ["b"]],
      ["Done", { "p-stage": "s2" }, ["a"]],
      ["No Stage", undefined, ["c"]],
    ]);
  });
});
