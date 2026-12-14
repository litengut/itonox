import { describe, expect, it } from "vitest";
import type { Note } from "../notes";
import { readTags } from "../properties/model";
import { normalizeTag } from "../tagQuery";
import { walkTagTree } from "../tagTree";
import {
  groupedView,
  queryTree,
  queryView,
  structuralTags,
  type FolderOverrides,
  type IndexedNote,
} from "./model";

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
  it("lists OneNote pages oldest first", () => {
    const page = (id: string, creationDate: string): Note => ({
      ...note(id, ["onenote"]),
      creationDate,
      oneNote: {
        siteUrl: "",
        notebookId: "",
        notebookName: "",
        sectionPath: "",
        sectionName: "",
        groupPath: [],
        pageId: id,
        revision: "",
        baselineText: {},
      },
    });
    const notes = [
      page("new", "2026-12-01"),
      page("old", "2025-01-01"),
      page("mid", "2026-03-01"),
    ];
    const { tree } = queryTree(index(notes), "onenote");
    expect(tree.items.map((item) => item.id)).toEqual(["old", "mid", "new"]);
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
        terms: [],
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
  const synced = (id: string, notebookName: string, sectionName: string): Note => ({
    ...note(id, ["onenote", notebookName.toLowerCase(), sectionName.toLowerCase()]),
    oneNote: {
      siteUrl: "s",
      notebookId: "n",
      notebookName,
      sectionPath: "p",
      sectionName,
      pageId: id,
    } as Note["oneNote"],
  });

  it("names tree branches after the synced OneNote levels in any query", () => {
    const notes = index([synced("a", "Mathe", "Integrale"), synced("b", "Mathe", "Ableitung")]);
    const view = queryView(notes, "mathe", undefined, true);
    const keys = new Map<string, string>();
    walkTagTree(view.tree.children, (node) => {
      keys.set(node.tag, node.key);
    });
    const section = view.looks.get(keys.get("integrale")!);
    expect(section?.label).toBe("Integrale");
    expect(section?.section?.sectionName).toBe("Integrale");
  });

  it("skips looks for list queries", () => {
    const notes = index([synced("a", "Mathe", "Integrale")]);
    expect(queryView(notes, "mathe").looks.size).toBe(0);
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
