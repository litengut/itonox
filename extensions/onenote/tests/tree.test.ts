import { describe, expect, it, vi } from "vitest";
import type { Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/tags/tagQuery";
import { noteTags } from "@itonox/tags/noteTags";
import { walkTagTree } from "@itonox/tags/tagTree";
import { queryTree, queryView, structuralTags, type IndexedNote } from "@itonox/sidebar/model";
import type { OneNoteActions } from "../src/actions";
import { oneNoteTreeDecorator } from "../src/tree";

vi.mock("../src/ui/OneNoteUI", () => ({ bumpOneNoteSync: () => {} }));

const actions = { upload: vi.fn(), create: vi.fn(), open: vi.fn() } as unknown as OneNoteActions;
const decorators = [oneNoteTreeDecorator(actions)];

function index(notes: Note[]): IndexedNote[] {
  const structure = structuralTags(notes);
  return notes.map((item, i) => {
    const order = [...new Set(noteTags(item).map(normalizeTag))];
    return { item, order, structure: structure(i, order), tags: new Set(order) };
  });
}

const page = (id: string, notebookName: string, sectionName: string, creationDate = "2026-12-09"): Note => ({
  id,
  title: id,
  kind: "canvas",
  updated: Date.now(),
  creationDate,
  markdown: "",
  properties: { tags: ["onenote", notebookName.toLowerCase(), sectionName.toLowerCase()].filter(Boolean) },
  elements: [],
  files: {},
  oneNote: {
    siteUrl: "s",
    notebookId: "n",
    notebookName,
    sectionPath: "p",
    sectionName,
    groupPath: [],
    pageId: id,
  } as unknown as Note["oneNote"],
});

describe("OneNote tree decorator", () => {
  it("lists OneNote pages oldest first", () => {
    const notes = [
      page("new", "", "", "2026-12-01"),
      page("old", "", "", "2025-01-01"),
      page("mid", "", "", "2026-03-01"),
    ];
    const { tree } = queryTree(index(notes), "onenote", undefined, undefined, decorators);
    expect(tree.items.map((item) => item.id)).toEqual(["old", "mid", "new"]);
  });

  it("names branches after the synced levels; sections take drops", () => {
    const notes = index([page("a", "Mathe", "Integrale"), page("b", "Mathe", "Ableitung")]);
    const view = queryView(notes, "mathe", undefined, true, undefined, decorators);
    const keys = new Map<string, string>();
    walkTagTree(view.tree.children, (node) => {
      keys.set(node.tag, node.key);
    });
    const section = view.looks.get(keys.get("integrale")!);
    expect(section?.label).toBe("Integrale");
    section?.drop?.("x");
    expect(actions.upload).toHaveBeenCalledWith("x", expect.objectContaining({ sectionName: "Integrale" }));
    expect(section?.actions?.map((action) => action.label)).toEqual(["Open in OneNote"]);
  });
});
