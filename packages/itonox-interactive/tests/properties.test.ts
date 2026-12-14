import { afterEach, describe, expect, it } from "vitest";
import { newNote, type Note } from "@itonox/notes";
import {
  builtIns,
  propertyDefinitions,
  publishDefinitions,
  withTags,
} from "@itonox/tags/properties/model";
import type { PropertyDefinition } from "@itonox/tags/properties/types";
import { propertyActions } from "@itonox/tags/properties/actions";
import { createPropertySignals } from "../src/renderer/propertySignals";
import { createNotePropertySource, inferPropertyType } from "../src/properties";

const rating: PropertyDefinition = {
  id: "p-rating",
  key: "rating",
  name: "Rating",
  type: "number",
};
const status: PropertyDefinition = {
  id: "p-status",
  key: "status",
  name: "Status",
  type: "select",
  options: [
    { id: "o-todo", name: "To do" },
    { id: "o-done", name: "Done" },
  ],
};

function setup() {
  publishDefinitions([...builtIns, rating, status]);
  let note: Note = withTags(
    { ...newNote("markdown", "Book"), properties: { "p-status": "o-todo" } },
    ["reading"],
  );
  const source = createNotePropertySource(
    () => note,
    (edit) => {
      note = edit(note);
    },
  );
  return { source, note: () => note };
}

afterEach(() => publishDefinitions(builtIns));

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
    publishDefinitions(builtIns);
    let notes = [newNote("markdown", "First"), newNote("markdown", "Second")];
    const update = (id: string, edit: (note: Note) => Note) => {
      notes = notes.map((note) => (note.id === id ? edit(note) : note));
    };
    const actions = propertyActions({
      locked: () => false,
      notes: () => notes,
      definitions: propertyDefinitions,
      save: publishDefinitions,
      commit: (next) => {
        notes = next;
      },
      update,
      error: (message) => {
        throw new Error(message);
      },
    });
    const [first, second] = notes.map(({ id }) =>
      createNotePropertySource(
        () => notes.find((note) => note.id === id),
        (edit) => update(id, edit),
        actions.createProperty,
      ),
    );
    const signals = createPropertySignals(first.set);
    const [goal, setGoal] = signals.use<number>("Reading Goal");
    setGoal(12);
    expect(goal()).toBe(12);
    signals.receive(first.values());
    expect(goal()).toBe(12);
    const def = propertyDefinitions().at(-1)!;
    expect(def).toMatchObject({
      name: "Reading Goal",
      key: "reading-goal",
      type: "number",
    });
    expect(second.get(def.id)).toBeUndefined();
    expect(actions.saveProperty({ ...def, name: "Annual Target" })).toBe(true);
    expect(second.resolve("Reading Goal")?.id).toBe(def.id);
    expect(second.resolve("annual-target")?.id).toBe(def.id);
    second.set(" ANNUAL   target ", 8);
    expect(first.get(def.id)).toBe(12);
    expect(second.get(def.id)).toBe(8);
    expect(propertyDefinitions()).toHaveLength(builtIns.length + 1);
    first.dispose();
    second.dispose();
  });

  it("infers only types that fit the whole value", () => {
    expect(inferPropertyType("2026-02-29")).toEqual({ type: "text" });
    expect(inferPropertyType("2028-02-29")).toEqual({ type: "date" });
    expect(inferPropertyType("https://example.com")).toEqual({ type: "url" });
    expect(inferPropertyType(["2026-01-01", "later"])).toEqual({
      type: "array",
      itemType: "text",
    });
    expect(inferPropertyType([false, true])).toEqual({
      type: "array",
      itemType: "checkbox",
    });
    expect(inferPropertyType([1, false])).toBeUndefined();
    expect(inferPropertyType(Infinity)).toBeUndefined();
  });
});
