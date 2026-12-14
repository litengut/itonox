import { afterEach, describe, expect, it } from "vitest";
import { applyNoteChange, noteInfo } from "../interactive/sdk";
import { newNote, type Note } from "../notes";
import { propertyActions } from "./actions";
import { legacyAdapter } from "./legacy";
import {
  builtIns,
  loadDefinitions,
  projectTags,
  publishDefinitions,
  readProperty,
  storedNote,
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
        note.id === id ? projectTags(change(note), defs) : note,
      );
    },
    error: () => {},
  });
  return { ...actions, notes: () => notes, defs: () => defs };
}

describe("property values", () => {
  it("migrates only meaningful pairs and keeps settings, casing and additional colons", () => {
    const adapter = legacyAdapter(
      builtIns,
      [{ tag: "project:one", icon: "Star", color: "red-400" }],
      [{ key: "project", folder: false, display: "pair" }],
    );
    adapter.importSettings();
    const note = adapter.importTags({
      ...newNote("markdown", "Legacy"),
      tags: ["topic/a", "project:one", "Project:Two:more", "project:", ":bad"],
    });
    const defs = loadDefinitions(JSON.parse(JSON.stringify(adapter.definitions())));
    const def = defs.find((d) => d.key === "project")!;
    expect(def).toMatchObject({ type: "multi-select", folder: false, display: "pair" });
    expect(def.options?.[0]).toMatchObject({ icon: "Star", color: "red-400" });
    expect(note.properties?.tags).toEqual(["topic/a", "project:", ":bad"]);
    expect(note.properties?.[def.id]).toEqual(def.options?.map((o) => o.id));
    expect(storedNote(note)).not.toHaveProperty("tags");
    expect(projectTags(storedNote(note), defs).tags).toEqual([
      "topic/a",
      "project:",
      ":bad",
      "project:one",
      "project:Two:more",
    ]);
    const updated = legacyAdapter(defs).importTags({
      ...note,
      tags: ["work", "project:one"],
    });
    expect(updated.properties?.[def.id]).toEqual([def.options![0]!.id]);
    expect(updated.properties?.tags).toEqual(["work"]);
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
    expect(app.notes()[0]!.tags).toEqual(["stage:First"]);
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
      "created",
      "modified",
      "opened",
    ]);
  });
});
