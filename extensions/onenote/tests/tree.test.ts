import { readTags } from "@itonox/query/tags";
import { describe, expect, it, vi } from "vitest";
import type { Note } from "@itonox/core/notes";
import { withProp } from "@itonox/core/properties";
import { testNote } from "@itonox/core/testing";
import { normalizeTag } from "@itonox/query/tagQuery";
import { queryTree, queryView, type IndexedNote } from "@itonox/sidebar/model";
import type { OneNoteActions } from "../src/actions";
import { createTestCatalog } from "@itonox/property-types/testing";
import { oneNoteContributions } from "../src/properties";
import { oneNoteTreeDecorator } from "../src/tree";

vi.mock("../src/ui/OneNoteUI", () => ({ bumpOneNoteSync: () => {} }));

const actions: OneNoteActions = { upload: vi.fn(), create: vi.fn(), open: vi.fn(), exportDrawing: vi.fn() };
const decorators = [oneNoteTreeDecorator(actions)];
const { catalog } = createTestCatalog({ contributions: oneNoteContributions });

function index(notes: Note[]): IndexedNote[] {
  return notes.map((item) => ({ item, tags: new Set(readTags(item).map(normalizeTag)) }));
}

const page = (
  id: string,
  notebookName: string,
  sectionName: string,
  creationDate = "2026-12-09",
  groupPath: string[] = [],
): Note =>
  withProp(
    testNote(
      id,
      {
        kind: "canvas",
        title: id,
        created: Date.parse(`${creationDate}T12:00:00`),
        modified: Date.now(),
      },
      { elements: [], files: {} },
    ),
    "onenote:link",
    {
      siteUrl: "s",
      notebookId: `/sites/${notebookName}`,
      notebookName,
      sectionPath: `/sites/${notebookName}/${sectionName}.one`,
      sectionName,
      groupPath,
      pageId: id,
      revision: "",
      baselineText: {},
    },
  );

describe("OneNote tree decorator", () => {
  it("lists OneNote pages oldest first", () => {
    const notes = [
      page("new", "Mathe", "Integrale", "2026-12-01"),
      page("old", "Mathe", "Integrale", "2025-01-01"),
      page("mid", "Mathe", "Integrale", "2026-03-01"),
    ];
    const { tree } = queryTree(index(notes), "has:onenote-path", catalog, decorators);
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
    const view = queryView(notes, "has:onenote-path", catalog, true, decorators);
    const labels: string[] = [];
    const walk = (nodes: typeof view.tree.children) => {
      for (const node of nodes) {
        labels.push(view.looks.get(node.key)?.label ?? node.tag);
        walk(node.children);
      }
    };
    walk(view.tree.children);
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
