import { describe, expect, it, vi } from "vitest";
import type { Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/properties/tagQuery";
import { readTags } from "@itonox/properties/model";
import { walkTagTree } from "@itonox/properties/tagTree";
import { queryTree, queryView, structuralTags, type IndexedNote } from "@itonox/sidebar/model";
import type { OneNoteActions } from "../src/actions";
import { registerOneNoteProperties } from "../src/properties";
import { oneNoteTreeDecorator } from "../src/tree";

vi.mock("../src/ui/OneNoteUI", () => ({ bumpOneNoteSync: () => {} }));

const actions = { upload: vi.fn(), create: vi.fn(), open: vi.fn() } as unknown as OneNoteActions;
const decorators = [oneNoteTreeDecorator(actions)];
registerOneNoteProperties();

function index(notes: Note[]): IndexedNote[] {
  const structure = structuralTags(notes);
  return notes.map((item, i) => {
    const order = [...new Set(readTags(item).map(normalizeTag))];
    return { item, order, structure: structure(i, order), tags: new Set(order) };
  });
}

const page = (
  id: string,
  notebookName: string,
  sectionName: string,
  creationDate = "2026-12-09",
  groupPath: string[] = [],
): Note => ({
  id,
  title: id,
  kind: "canvas",
  updated: Date.now(),
  creationDate,
  markdown: "",
  elements: [],
  files: {},
  oneNote: {
    siteUrl: "s",
    notebookId: `/sites/${notebookName}`,
    notebookName,
    sectionPath: `/sites/${notebookName}/${sectionName}.one`,
    sectionName,
    groupPath,
    pageId: id,
  } as unknown as Note["oneNote"],
});

describe("OneNote tree decorator", () => {
  it("lists OneNote pages oldest first", () => {
    const notes = [
      page("new", "Mathe", "Integrale", "2026-12-01"),
      page("old", "Mathe", "Integrale", "2025-01-01"),
      page("mid", "Mathe", "Integrale", "2026-03-01"),
    ];
    const { tree } = queryTree(index(notes), "has:onenote-path", undefined, undefined, decorators);
    const [notebook] = tree.children;
    expect(notebook!.children[0]!.items.map((item) => item.id)).toEqual(["old", "mid", "new"]);
  });

  it("builds the tree from the path, not from tags", () => {
    const notes = index([
      page("a", "Mathe", "Integrale"),
      page("b", "Mathe", "Ableitung", undefined, ["LK"]),
      // Same names in another notebook stay separate.
      page("c", "Physik", "Integrale"),
    ]);
    const view = queryView(notes, "has:onenote-path", undefined, true, undefined, decorators);
    const labels: string[] = [];
    walkTagTree(view.tree.children, (node) => {
      labels.push(view.looks.get(node.key)?.label ?? node.tag);
    });
    expect(labels).toEqual(["Mathe", "Integrale", "LK", "Ableitung", "Physik", "Integrale"]);

    const integrale = view.tree.children[0]!.children.find(
      (node) => view.looks.get(node.key)?.label === "Integrale",
    )!;
    expect(integrale.items.map((item) => item.id)).toEqual(["a"]);
    const section = view.looks.get(integrale.key);
    section?.drop?.("x");
    expect(actions.upload).toHaveBeenCalledWith("x", expect.objectContaining({ sectionName: "Integrale" }));
    expect(section?.actions?.map((action) => action.label)).toEqual(["Open in OneNote"]);
  });
});
