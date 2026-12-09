import { describe, expect, it } from "vitest";
import type { Note } from "../notes";
import { noteTags, normalizeTag } from "../tagQuery";
import { walkTagTree } from "../tagTree";
import { queryTree, structuralTags, type IndexedNote } from "./model";

function note(id: string, tags: string[]): Note {
  return {
    id,
    title: id,
    kind: "markdown",
    updated: Date.now(),
    creationDate: "2026-12-09",
    markdown: "",
    tags,
    elements: [],
    files: {},
  };
}

function index(notes: Note[]): IndexedNote[] {
  const structure = structuralTags(notes);
  return notes.map((item, i) => {
    const order = [...new Set(noteTags(item).map(normalizeTag))];
    return { item, structure: structure(i, order), tags: new Set(order) };
  });
}

function branchTags(notes: Note[], expression: string) {
  const { tree } = queryTree(index(notes), expression);
  const tags: string[] = [];
  walkTagTree(tree.children, (node) => tags.push(node.tag));
  return tags;
}

describe("queryTree", () => {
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
});
