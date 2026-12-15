import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { Note } from "@itonox/core/notes";
import { withTags } from "@itonox/query/tags";
import { testNote } from "@itonox/core/testing";
import type { SavedProperty } from "@itonox/core/properties";
import { createTestCatalog } from "@itonox/property-types/testing";
import { createPropertySignals } from "../src/renderer/propertySignals";
import { createNotePropertySource, inferPropertyType } from "../src/properties";

// Exercise Solid's client scheduler: the catalog applies a definition right away.
vi.mock("solid-js", async () => ({
  ...(await vi.importActual<typeof import("solid-js")>("solid-js")),
  ...(await import("@solidjs/signals")),
}));

const rating: SavedProperty = {
  id: "p-rating",
  key: "rating",
  name: "Rating",
  type: { id: "number" },
  access: "editable",
  owner: "user",
};
const status: SavedProperty = {
  id: "p-status",
  key: "status",
  name: "Status",
  type: {
    id: "select",
    options: [
      { id: "o-todo", name: "To do" },
      { id: "o-done", name: "Done" },
    ],
  },
  access: "editable",
  owner: "user",
};

function setup() {
  const { catalog, dispose } = createTestCatalog({ saved: [rating, status] });
  onTestFinished(dispose);
  let note: Note = withTags(
    testNote(
      "book",
      { kind: "markdown", title: "Book", properties: { "p-status": "o-todo" } },
      { text: "" },
    ),
    ["reading"],
  );
  const source = createNotePropertySource(
    catalog,
    () => note,
    (edit) => {
      note = edit(note);
    },
  );
  return { source, note: () => note };
}

describe("note property source", () => {
  it("reads the title and library properties by key, choices by name", () => {
    const { source } = setup();
    const values = source.values();
    expect(values.title).toBe("Book");
    expect(values.tags).toEqual(["reading"]);
    expect(values.status).toBe("To do");
    expect(values.rating).toBeUndefined();
    expect(source.resolve("Rating")?.id).toBe("p-rating");
    expect(source.resolve("rating")?.id).toBe("p-rating");
    expect(source.resolve("p-rating")?.name).toBe("rating");
    expect(source.list().map((def) => def.name)).toContain("rating");
  });

  it("writes typed values through setProperty, and clears with null", () => {
    const { source, note } = setup();
    source.set("rating", 4);
    expect(note().properties?.["p-rating"]).toBe(4);
    expect(source.get("p-rating")).toBe(4);
    source.set("status", "Done");
    expect(note().properties?.["p-status"]).toBe("o-done");
    source.set("rating", null);
    expect(note().properties?.["p-rating"]).toBeUndefined();
  });

  it("explains values and properties it can't write", () => {
    const { source } = setup();
    expect(() => source.set("rating", "four")).toThrow(
      'Rating takes a number, not "four".',
    );
    expect(() => source.set("status", "Later")).toThrow(/one of: To do, Done/);
    expect(() => source.set("title", "x")).toThrow(/can't be changed/);
    expect(() => source.set("created", "2026-01-01")).toThrow(
      /can't be changed/,
    );
    expect(() => source.set("mood", 1)).toThrow(/no property named mood/);
  });
});

describe("component-created properties", () => {
  it("shares definitions across notes and keeps labels, keys and values distinct", () => {
    const { catalog, dispose } = createTestCatalog();
    onTestFinished(dispose);
    let notes = [
      testNote("first", { kind: "markdown", title: "First" }, { text: "" }),
      testNote("second", { kind: "markdown", title: "Second" }, { text: "" }),
    ];
    const update = (id: string, edit: (note: Note) => Note) => {
      notes = notes.map((note) => (note.id === id ? edit(note) : note));
    };
    const [first, second] = notes.map(({ id }) =>
      createNotePropertySource(
        catalog,
        () => notes.find((note) => note.id === id),
        (edit) => update(id, edit),
        (name, type) => catalog.define({ name, type }),
      ),
    );
    const signals = createPropertySignals(first.set, (name) => catalog.resolve(name)?.property.key);
    const [goal, setGoal] = signals.use<number>("Reading Goal");
    setGoal(12);
    expect(goal()).toBe(12);
    signals.receive(first.values());
    expect(goal()).toBe(12);
    const def = catalog.resolve("Reading Goal")!.property;
    expect(def).toMatchObject({
      name: "Reading Goal",
      key: "reading-goal",
      type: { id: "number" },
    });
    expect(second.get(def.id)).toBeUndefined();
    catalog.redefine({ ...def, name: "Annual Target" });
    expect(second.resolve("Reading Goal")?.id).toBe(def.id);
    expect(second.resolve("annual-target")?.id).toBe(def.id);
    second.set(" ANNUAL   target ", 8);
    expect(first.get(def.id)).toBe(12);
    expect(second.get(def.id)).toBe(8);
    first.dispose();
    second.dispose();
  });

  it("infers only types that fit the whole value", () => {
    expect(inferPropertyType("2026-02-29")).toEqual({ id: "text" });
    expect(inferPropertyType("2028-02-29")).toEqual({ id: "date" });
    expect(inferPropertyType("https://example.com")).toEqual({ id: "url" });
    expect(inferPropertyType(["2026-01-01", "later"])).toEqual({
      id: "list",
      item: "text",
    });
    expect(inferPropertyType([false, true])).toEqual({
      id: "list",
      item: "checkbox",
    });
    expect(inferPropertyType([1, false])).toBeUndefined();
    expect(inferPropertyType(Infinity)).toBeUndefined();
  });
});
