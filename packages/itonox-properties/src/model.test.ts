import { afterEach, describe, expect, it } from "vitest";
import { applyNoteChange, noteInfo } from "@itonox/interactive/renderer/sdk";
import { newNote, type Note } from "@itonox/notes";
import { propertyActions } from "./actions";
import {
  adoptShadowedBuiltIns,
  categoriesToTagOptions,
  moveShadowedValues,
  parseCategories,
  tagsToProperties,
} from "./legacy";
import { defaultTagColor } from "./sidebarModel";
import { groupByProperty, matchPropertyTerm, parsePropertyTerm, termValue } from "@itonox/query/query";
import {
  builtIns,
  isReadOnlyProperty,
  loadDefinitions,
  propertyDefinitions,
  registerDerivedProperty,
  readTags,
  publishDefinitions,
  readProperty,
  withTags,
  validValue,
} from "./model";
import type { PropertyDefinition } from "./types";

afterEach(() => publishDefinitions(builtIns));

function fixture() {
  let defs = builtIns;
  let notes: Note[] = [newNote("markdown", "One"), newNote("canvas", "Two")];
  const actions = propertyActions({
    locked: () => false,
    notes: () => notes,
    definitions: () => defs,
    save: (next) => {
      defs = next;
      publishDefinitions(next);
    },
    commit: (items) => {
      notes = items;
    },
    update: (id, change) => {
      notes = notes.map((note) =>
        note.id === id ? change(note) : note,
      );
    },
    error: () => {},
  });
  return { ...actions, notes: () => notes, defs: () => defs };
}

describe("property values", () => {
  it("moves the template and view-mode tags onto built-in properties", () => {
    const note = withTags(newNote("markdown", "T"), ["Template", "view-mode", "work"]);
    const moved = tagsToProperties(note);
    expect(moved.properties?.template).toBe(true);
    expect(moved.properties?.["read-only"]).toBe(true);
    expect(readTags(moved)).toEqual(["work"]);
    const plain = withTags(newNote("markdown", "P"), ["work", "constructor"]);
    expect(tagsToProperties(plain)).toBe(plain);
  });

  it("merges custom properties shadowed by a new built-in, or renames them", () => {
    const custom: PropertyDefinition[] = [
      ...builtIns,
      { id: "c1", key: "path", name: "Path", type: "text" },
      { id: "c2", key: "summary", name: "Summary", type: "number" },
    ];
    const adopted = adoptShadowedBuiltIns(custom);
    expect(adopted.moves).toEqual(new Map([["c1", "path"]]));
    expect(adopted.definitions.find((def) => def.id === "c1")).toBeUndefined();
    expect(adopted.definitions.find((def) => def.id === "c2")).toMatchObject({
      key: "summary-custom",
      name: "Summary custom",
    });
    const note = { ...newNote("markdown", "N"), properties: { c1: "a/b" } };
    expect(moveShadowedValues(note, adopted.moves).properties).toEqual({ path: "a/b" });
    expect(adoptShadowedBuiltIns(builtIns).changed).toBe(false);
  });

  it("moves saved categories onto the tags options once, ignoring groups and automatic chips", () => {
    const categories = parseCategories([
      "plain",
      { tag: "Work", color: "Sky", icon: "Star", parents: ["x"], folder: true },
      { tag: "has:due", automatic: true },
      { tag: "ideas", color: "red-400", icon: "bogus" },
    ]);
    expect(categories.map((c) => c.tag)).toEqual(["plain", "Work", "ideas"]);
    const stored = loadDefinitions(
      JSON.parse(
        JSON.stringify(
          categoriesToTagOptions(builtIns, [
            ...categories,
            { tag: "work", color: "red-500", icon: "Flag" },
          ]),
        ),
      ),
    );
    const tags = stored.find((def) => def.id === "tags")!;
    expect(tags.options).toEqual([
      { id: "plain", name: "plain", color: defaultTagColor("plain"), icon: "Tag" },
      { id: "Work", name: "Work", color: "red-500", icon: "Flag" },
      { id: "ideas", name: "ideas", color: "red-400", icon: "Tag" },
    ]);
    expect(categoriesToTagOptions(builtIns, [])).toBe(builtIns);
  });

  it("uses stable option ids and rejects destructive conversions across the library", () => {
    const app = fixture();
    const def = app.createProperty("Stage", "multi-select")!;
    const a = app.addPropertyOption(def.id, "alpha")!;
    const b = app.addPropertyOption(def.id, "beta")!;
    const [one, two] = app.notes();
    expect(app.setProperty(one!.id, def.id, [a.id])).toBe(true);
    expect(app.setProperty(two!.id, def.id, [a.id, b.id])).toBe(true);
    expect(app.saveProperty({ ...def, options: [a], type: "select" })).toBe(false);
    expect(app.notes()[0]!.properties?.[def.id]).toEqual([a.id]);
    expect(app.saveProperty({ ...def, options: [a, b], type: "select" })).toBe(false);
    expect(app.saveProperty({ ...def, options: [{ ...a, name: "First" }, b] })).toBe(true);
    expect(readTags(app.notes()[0]!)).toEqual([]);
    expect(app.setProperty(one!.id, "tags", ["work"])).toBe(true);
    expect(app.setProperty(one!.id, "tags", undefined)).toBe(true);
    expect(app.notes()[0]!.properties?.[def.id]).toEqual([a.id]);
    app.deleteProperty(def.id);
    expect(app.notes().every((note) => !note.properties?.[def.id])).toBe(true);
  });

  it("preserves ordered duplicates, false and zero and rejects mixed types", () => {
    const app = fixture();
    const scores = app.createProperty("Scores", "array", "number")!;
    const flags = app.createProperty("Flags", "array", "checkbox")!;
    const note = app.notes()[0]!;
    expect(app.setProperty(note.id, scores.id, [1, 0, 1])).toBe(true);
    expect(app.setProperty(note.id, scores.id, [1, "2"])).toBe(false);
    expect(app.setProperty(note.id, flags.id, [false, true, false])).toBe(true);
    const changed = applyNoteChange(app.notes()[0]!, {
      properties: { [scores.id]: [0, 1, 1] },
    });
    expect(readProperty(changed, scores)).toEqual([0, 1, 1]);
    expect(noteInfo(changed).properties[flags.id]).toEqual([false, true, false]);
    expect(() => applyNoteChange(changed, { properties: { [flags.id]: [3] } })).toThrow();
    expect(app.saveProperty({ ...scores, type: "number" })).toBe(false);
  });

  it("protects built-ins and rejects invalid calendar days and unsafe links", () => {
    const app = fixture();
    const date = app.createProperty("Deadline", "date")!;
    const link = app.createProperty("Sources", "array", "url")!;
    expect(app.createProperty("Tags", "text")).toBeNull();
    app.deleteProperty("tags");
    expect(app.defs().find((d) => d.id === "tags")).toBeDefined();
    expect(app.setProperty(app.notes()[0]!.id, "created", "2026-03-01")).toBe(false);
    expect(validValue(date, "2026-02-29")).toBe(false);
    expect(validValue(link, ["https://example.com", "javascript:void(0)"])).toBe(false);
    expect(loadDefinitions([]).map((d: PropertyDefinition) => d.id)).toEqual([
      "tags",
      "path",
      "template",
      "read-only",
      "summary",
      "description",
      "terms",
      "created",
      "modified",
      "opened",
    ]);
  });
});

describe("derived properties", () => {
  const words: PropertyDefinition = {
    id: "words",
    key: "words",
    name: "Words",
    type: "number",
    builtIn: true,
  };

  it("reads, filters and groups like typed values but can't be written or stored", () => {
    const app = fixture();
    const [one, two] = app.notes() as [Note, Note];
    const unregister = registerDerivedProperty(words, (note) =>
      note.id === one.id ? 12 : note.id === two.id ? "bad" : undefined,
    );
    const def = propertyDefinitions().find((d) => d.id === "words")!;
    expect(def.source).toBe("computed");
    expect(isReadOnlyProperty(def)).toBe(true);
    expect(readProperty(one, def)).toBe(12);
    expect(readProperty(two, def)).toBeUndefined(); // wrong type reads as empty
    const term = parsePropertyTerm("words:>10")!;
    expect(matchPropertyTerm(term, one)).toBe(true);
    expect(matchPropertyTerm(term, two)).toBe(false);
    expect(termValue(parsePropertyTerm("words:12")!)).toBeUndefined();
    const groups = groupByProperty(app.notes(), def);
    expect(groups[0]).toMatchObject({ key: "12", items: [one] });
    expect(groups[0]!.initial).toBeUndefined();

    expect(app.setProperty(one.id, "words", 3)).toBe(false);
    expect(app.saveProperty({ ...def, name: "Count" })).toBe(false);
    expect(app.createProperty("Words", "text")).toBeNull();
    const created = app.createProperty("Deadline", "date")!;
    expect(app.defs().some((d) => d.id === "words")).toBe(false);
    expect(propertyDefinitions().map((d) => d.id)).toContain(created.id);
    expect(propertyDefinitions().map((d) => d.id)).toContain("words");
    expect(loadDefinitions([{ ...def }]).some((d) => d.id === "words")).toBe(false);

    unregister();
    unregister();
    expect(propertyDefinitions().some((d) => d.id === "words")).toBe(false);
  });

  it("rejects built-in ids and automatic types; re-registering replaces", () => {
    expect(() => registerDerivedProperty({ ...words, id: "tags", key: "tags" }, () => 1)).toThrow();
    expect(() => registerDerivedProperty({ ...words, type: "automatic" }, () => 1)).toThrow();
    const first = registerDerivedProperty(words, () => 1);
    const second = registerDerivedProperty({ ...words, name: "Word count" }, () => 2);
    first();
    expect(propertyDefinitions().find((d) => d.id === "words")?.name).toBe("Word count");
    second();
    expect(propertyDefinitions().some((d) => d.id === "words")).toBe(false);
  });
});
