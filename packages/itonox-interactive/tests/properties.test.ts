import { afterEach, describe, expect, it } from "vitest";
import { newNote, type Note } from "@itonox/notes";
import {
  builtIns,
  publishDefinitions,
  withTags,
} from "@itonox/tags/properties/model";
import type { PropertyDefinition } from "@itonox/tags/properties/types";
import { createNotePropertySource } from "../src/properties";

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
