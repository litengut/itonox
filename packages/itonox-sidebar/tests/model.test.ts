import { readTags } from "@itonox/query/tags";
import { describe, expect, it } from "vitest";
import { noteCreationDate, type Note } from "@itonox/core/notes";
import { testNote } from "@itonox/core/testing";
import { normalizeTag } from "@itonox/query/tagQuery";
import {
  arrangedIds,
  groupedView,
  manualOrder,
  queryTree,
  queryView,
  type IndexedNote,
} from "../src/model";
import { createTestCatalog } from "@itonox/property-types/testing";
import type { TreeDecorator } from "@itonox/query/treeDecorators";

const defaultCreated = new Date(2026, 11, 9, 12).getTime();

function note(id: string, tags: string[], created = defaultCreated): Note {
  return testNote(
    id,
    { kind: "markdown", title: id, created, modified: Date.now(), properties: { tags } },
    { text: "" },
  );
}

function index(notes: Note[]): IndexedNote[] {
  return notes.map((item) => ({ item, tags: new Set(readTags(item).map(normalizeTag)) }));
}

function inPath(id: string, path: string, tags: string[] = ["work"]): Note {
  return testNote(
    id,
    { kind: "markdown", title: id, created: defaultCreated, modified: Date.now(), properties: { tags, path } },
    { text: "" },
  );
}

const stage = {
  id: "p-stage",
  key: "stage",
  name: "Stage",
  access: "editable" as const,
  owner: "user",
  type: {
    id: "select" as const,
    options: [
      { id: "s1", name: "Draft" },
      { id: "s2", name: "Done" },
    ],
  },
};

const { catalog } = createTestCatalog({ saved: [stage] });

describe("queryTree", () => {
  it("lists a source's pages in its decorator's order", () => {
    const decorator: TreeDecorator = {
      id: "sync",
      order: {
        owns: (item) => readTags(item).includes("synced"),
        compare: (a, b) => noteCreationDate(a).localeCompare(noteCreationDate(b)),
      },
    };
    const page = (id: string, creationDate: string): Note => {
      const [y, m, d] = creationDate.split("-").map(Number);
      return note(id, ["synced"], new Date(y!, m! - 1, d!, 12).getTime());
    };
    const notes = [page("new", "2026-12-01"), page("old", "2025-01-01"), page("mid", "2026-03-01")];
    const { tree } = queryTree(index(notes), "synced", catalog, [decorator]);
    expect(tree.items.map((item) => item.id)).toEqual(["old", "mid", "new"]);
    // Without the decorator they keep their order.
    expect(queryTree(index(notes), "synced", catalog, []).tree.items.map((item) => item.id)).toEqual([
      "new",
      "old",
      "mid",
    ]);
  });

  it("nests notes by their path, notes without one after the branches", () => {
    const notes = [
      inPath("a", "Work/Clients/Acme"),
      inPath("b", " Work / Clients "),
      inPath("c", "Work"),
      inPath("d", "Home//Garden"),
      note("e", ["work"]),
    ];
    const { tree } = queryTree(index(notes), "work", catalog, []);
    expect(tree.children.map((node) => node.key)).toEqual(["path:Home", "path:Work"]);
    const work = tree.children[1]!;
    expect(work.items.map((item) => item.id)).toEqual(["c"]);
    expect(work.all.map((item) => item.id).sort()).toEqual(["a", "b", "c"]);
    const clients = work.children[0]!;
    expect(clients.path).toEqual(["Work", "Clients"]);
    expect(clients.items.map((item) => item.id)).toEqual(["b"]);
    expect(clients.children.map((node) => node.key)).toEqual(["path:Work/Clients/Acme"]);
    expect(tree.children[0]!.children[0]!.key).toBe("path:Home/Garden");
    expect(tree.items.map((item) => item.id)).toEqual(["e"]);
  });

  it("only nests the query's matching notes", () => {
    const notes = [inPath("a", "Work/A", ["work"]), inPath("b", "Other/B", ["home"])];
    const { tree } = queryTree(index(notes), "work", catalog, []);
    expect(tree.children.map((node) => node.key)).toEqual(["path:Work"]);
  });

  it("lets a decorator's folders win over the path property", () => {
    const decorator: TreeDecorator = {
      id: "sync",
      path: (item) =>
        item.id === "a" ? [{ key: "root", label: "Source", icon: [] }] : undefined,
    };
    const notes = [inPath("a", "Work/A"), inPath("b", "Work/B")];
    const { tree, looks } = queryTree(index(notes), "work", catalog, [decorator]);
    expect(tree.children.map((node) => node.key).sort()).toEqual(["path:Work", "sync:root"]);
    expect(looks.get("sync:root")?.label).toBe("Source");
  });
});

describe("queryView", () => {
  // A source that places its pages by their own path, not by tags.
  const decorator: TreeDecorator = {
    id: "sync",
    path: (item) => {
      const raw = item.properties.where;
      const where = Array.isArray(raw)
        ? Array.from(raw).filter((s): s is string => typeof s === "string")
        : undefined;
      return where?.map((label, depth) => ({
        key: where.slice(0, depth + 1).join("/"),
        label,
        icon: [],
        drop: () => {},
      }));
    },
  };
  const synced = (id: string, ...where: string[]) =>
    testNote(id, { kind: "markdown", title: id, properties: { tags: ["synced"], where } });

  it("places a source's notes by its path, with the source's looks", () => {
    const notes = index([synced("a", "Mathe", "Integrale"), synced("b", "Mathe", "Ableitung"), note("c", ["synced", "x"])]);
    const view = queryView(notes, "synced", catalog, true, [decorator]);
    const [mathe] = view.tree.children;
    expect(view.looks.get(mathe!.key)?.label).toBe("Mathe");
    expect(mathe!.children.map((node) => view.looks.get(node.key)?.label)).toEqual(["Ableitung", "Integrale"]);
    expect(mathe!.children[1]!.items.map((item) => item.id)).toEqual(["a"]);
    expect(view.looks.get(mathe!.children[1]!.key)?.drop).toBeTypeOf("function");
  });

  it("skips looks for list queries", () => {
    const notes = index([synced("a", "Mathe", "Integrale")]);
    expect(queryView(notes, "synced", catalog, false, [decorator]).looks.size).toBe(0);
  });
});

describe("groupedView", () => {
  it("groups a saved query's results by a property", () => {
    const def = catalog.get("p-stage")!.property;
    const a = { ...note("a", ["work"]), properties: { tags: ["work"], "p-stage": "s2" } };
    const b = { ...note("b", ["work"]), properties: { tags: ["work"], "p-stage": "s1" } };
    const c = note("c", ["work"]);
    const view = groupedView(index([a, b, c, note("d", ["home"])]), "work", def, catalog);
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

describe("manual order", () => {
  const ordered = (id: string, order?: number) =>
    order === undefined ? note(id, []) : { ...note(id, []), properties: { tags: [], order } };

  it("lists arranged notes by their order, then the rest as they came", () => {
    const items = [ordered("new"), ordered("b", 1), ordered("old"), ordered("a", 0)];
    expect(manualOrder(items, (item) => item).map((item) => item.id)).toEqual(["a", "b", "new", "old"]);
  });

  it("keeps the list as it came when nothing was arranged", () => {
    const items = [ordered("x"), ordered("y")];
    expect(manualOrder(items, (item) => item).map((item) => item.id)).toEqual(["x", "y"]);
  });

  it("moves a note before or after another in its folder", () => {
    expect(arrangedIds(["a", "b", "c"], "c", "a", true)).toEqual(["c", "a", "b"]);
    expect(arrangedIds(["a", "b", "c"], "a", "c", false)).toEqual(["b", "c", "a"]);
    expect(arrangedIds(["a", "b", "c"], "a", "b", true)).toEqual(["a", "b", "c"]);
  });

  it("inserts a note from another folder, or appends it when the target is gone", () => {
    expect(arrangedIds(["a", "b"], "x", "b", true)).toEqual(["a", "x", "b"]);
    expect(arrangedIds(["a", "b"], "x", "gone", true)).toEqual(["a", "b", "x"]);
  });
});
