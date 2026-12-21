import { readTags } from "@itonox/query/tags";
import { describe, expect, it, vi } from "vitest";
import type { Note } from "@itonox/core/notes";
import { prop, withProp } from "@itonox/core/properties";
import { testNote } from "@itonox/core/testing";
import { normalizeTag } from "@itonox/query/tagQuery";
import { queryTree, queryView, type IndexedNote } from "@itonox/sidebar/model";
import type { OneNoteActions, OneNoteServices } from "../src/actions";
import { createTestCatalog } from "@itonox/property-types/testing";
import { oneNoteContributions } from "../src/properties";
import { localCopy, pageTransfers } from "../src/transfers";
import { knownSections, oneNoteQuery, oneNoteTreeDecorator, sectionAtPath } from "../src/tree";

const { upload, invoke } = vi.hoisted(() => ({ upload: vi.fn(), invoke: vi.fn() }));
vi.mock("../src/client", () => ({ oneNoteApi: { invoke } }));
vi.mock("../src/syncActions", () => ({
  listedSections: () => [],
  uploadNoteToOneNoteSection: upload,
}));
vi.mock("../src/ui/OneNoteUI", () => ({
  bumpOneNoteSync: vi.fn(),
  setFooterBusyLabel: vi.fn(),
  footerBusyLabel: () => null,
}));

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

describe("OneNote custom query", () => {
  it("owns page actions and exposes paste only on sections after copying", () => {
    const source = page("a", "Book", "First");
    const notes = [source, page("b", "Book", "Second")];
    const services = {
      notes: { latest: () => notes },
      ui: { message: vi.fn() },
    } as unknown as OneNoteServices;
    const owner = oneNoteQuery(services, actions);
    const build = () => owner.build(index(notes), catalog);
    const before = build();
    expect([...before.looks.values()].some((look) => look.actions?.some((a) => a.id === "paste"))).toBe(false);
    const menu = owner.noteActions!(source);
    expect(menu.map((a) => a.id)).toEqual(["open-in-onenote", "copy", "cut", "clone", "local"]);
    menu.find((action) => action.id === "copy")!.run();
    const view = build();
    const destinations = [...view.looks.values()].filter((look) => look.actions?.some((a) => a.id === "paste"));
    expect(destinations.map((look) => look.label)).toEqual(["First", "Second"]);
    expect(destinations[1]!.dropEffect!("a")).toBe("move");
    const paste = owner.noteActions!(notes[1]!).find((a) => a.id === "paste");
    expect(paste?.shortcut).toBe("v");
  });

  it("creates an independent local clone without changing the original link", () => {
    const source = page("a", "Book", "First");
    const clone = localCopy(source);
    expect(clone.id).not.toBe(source.id);
    expect(prop(clone, "onenote:link")).toBeUndefined();
    expect(prop(source, "onenote:link")?.pageId).toBe("a");
  });
});

it.each([false, true])("only removes the original after saving the move (saved=%s)", async (saved) => {
  const original = page("a", "Book", "First");
  const source = prop(original, "onenote:link")!;
  const note = withProp(original, "onenote:link", { ...source, revision: "r1" });
  const destination = { ...prop(page("b", "Book", "Second"), "onenote:link")!, revision: "r2" };
  const message = vi.fn();
  const ask = vi.fn();
  const update = vi.fn();
  const services = {
    library: { ready: () => true, busy: () => false },
    spaces: { activeTab: () => undefined },
    notes: { latest: () => [note], update, saved: async () => saved },
    canvas: { reload: vi.fn() },
    ui: { ask, message },
  } as unknown as OneNoteServices;
  invoke.mockClear();
  upload.mockClear().mockResolvedValue(withProp(note, "onenote:link", destination));
  pageTransfers(services).drop(note.id, destination);
  expect(upload).not.toHaveBeenCalled();
  ask.mock.calls[0]![0].confirm("");
  await vi.waitFor(() => expect(message).toHaveBeenCalled());
  expect(update).toHaveBeenCalledOnce();
  if (saved) {
    expect(invoke).toHaveBeenCalledWith("delete-page", {
      siteUrl: source.siteUrl,
      sectionPath: source.sectionPath,
      pageId: source.pageId,
      expectedRevision: "r1",
    });
  } else expect(invoke).not.toHaveBeenCalled();
});

describe("sectionAtPath", () => {
  const sections = knownSections([
    page("a", "Uni", "Mathe"),
    page("b", "Uni", "Mathe"),
    page("c", "Uni", "Physik", "2026-12-09", ["Semester 1"]),
  ]);

  it("lists each section of the synced pages once", () => {
    expect(sections.map((section) => section.sectionName)).toEqual(["Mathe", "Physik"]);
  });

  it("finds a section by notebook, groups and section names, ignoring case", () => {
    expect(sectionAtPath(sections, ["uni", " Mathe "])?.sectionName).toBe("Mathe");
    expect(sectionAtPath(sections, ["Uni", "Semester 1", "Physik"])?.sectionName).toBe("Physik");
  });

  it("finds nothing for a partial or unknown path", () => {
    expect(sectionAtPath(sections, ["Uni"])).toBeUndefined();
    expect(sectionAtPath(sections, ["Uni", "Physik"])).toBeUndefined();
    expect(sectionAtPath(sections, ["Uni", "Chemie"])).toBeUndefined();
  });
});
