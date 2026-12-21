import { describe, expect, it } from "vitest";
import {
  assembleNote,
  conflictOf,
  defaultCopiesProperty,
  isConflictCopy,
  isKind,
  isTemplate,
  noteData,
  noteFromTemplate,
  splitConflict,
} from "../src/notes";
import type { Property, PropertyEntry } from "../src/properties/types";

declare module "../src/notes/types" {
  interface NoteKinds {
    markdown: { text: string };
  }
}

const base = assembleNote("a", { kind: "markdown", title: "T", tags: ["x"] }, { text: "hello" });

describe("notes", () => {
  it("assembles and rejects reserved keys", () => {
    expect(base).toEqual({ id: "a", properties: base.properties, text: "hello" });
    expect(noteData(base)).toEqual({ text: "hello" });
    expect(() => assembleNote("a", {}, { id: "x" })).toThrow();
    expect(() => assembleNote("a", {}, { properties: {} })).toThrow();
    expect(isKind(base, "markdown")).toBe(true);
  });
  it("splits a conflict copy", () => {
    const copy = splitConflict(base, "git", { newId: "b", at: 5, summary: "s" });
    expect(copy.id).toBe("b");
    expect(conflictOf(copy)).toEqual({ of: "a", source: "git", at: 5, summary: "s" });
    expect(isConflictCopy(copy)).toBe(true);
    expect(isConflictCopy(base)).toBe(false);
    expect(noteData(copy)).toEqual({ text: "hello" });
    expect(copy.properties.tags).not.toBe(base.properties.tags);
  });
  it("creates from a template", () => {
    const tpl = assembleNote("t", { template: true, title: "Tpl", tags: ["x"], kind: "markdown" }, { text: "body" });
    expect(isTemplate(tpl)).toBe(true);
    const n = noteFromTemplate(tpl, {
      newId: "n",
      copiesProperty: (id) => id === "tags",
    });
    expect(n.id).toBe("n");
    expect(n.properties).toEqual({ tags: ["x"], kind: "markdown" });
    expect(noteData(n)).toEqual({ text: "body" });
  });
  it("derives the default copy rule", () => {
    const e = (id: string, access: Property["access"]): PropertyEntry => ({
      property: { id, key: id, name: id, type: { id: "custom:text" }, access, owner: "user", render: () => () => null },
    });
    expect(defaultCopiesProperty(e("kind", "readonly"))).toBe(true);
    expect(defaultCopiesProperty(e("tags", "editable"))).toBe(true);
    expect(defaultCopiesProperty(e("title", "editable"))).toBe(false);
    expect(defaultCopiesProperty(e("template", "editable"))).toBe(false);
    expect(defaultCopiesProperty(e("created", "readonly"))).toBe(false);
    expect(defaultCopiesProperty(undefined)).toBe(false);
  });
});
