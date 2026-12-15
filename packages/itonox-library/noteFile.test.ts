import { describe, expect, it } from "vitest";
import { migrateNoteFile, noteToFile } from "./noteFile";

const now = Date.UTC(2026, 11, 15, 12);
const ctx = (id: string) => ({ id, now });
const midnight = new Date(2025, 2, 4).getTime();

describe("migrateNoteFile: legacy", () => {
  it("maps a canvas note", () => {
    const { note, migrated, dropped } = migrateNoteFile(
      {
        id: "c1",
        title: "Sketch",
        kind: "canvas",
        creationDate: "2025-03-04",
        updated: 1700000000000,
        markdown: "",
        elements: [{ id: "e1", type: "rectangle" }],
        files: { f1: { id: "f1", mimeType: "image/png" } },
        properties: { tags: ["a", "template", "b"], priority: "high" },
        tags: ["b", "c", "view-mode"],
      },
      ctx("c1"),
    );
    expect(migrated).toBe(true);
    expect(dropped).toEqual({});
    expect(note).toEqual({
      id: "c1",
      properties: {
        title: "Sketch",
        kind: "canvas",
        created: midnight,
        modified: 1700000000000,
        tags: ["a", "b", "c"],
        template: true,
        "read-only": true,
        priority: "high",
      },
      data: { elements: [{ id: "e1", type: "rectangle" }], files: { f1: { id: "f1", mimeType: "image/png" } } },
    });
  });

  it("maps a markdown note and falls back to the day of `updated` for a missing day", () => {
    const { note } = migrateNoteFile(
      { id: "m1", title: "Hi", kind: "markdown", updated: 5, markdown: "# Hi", elements: [], files: {} },
      ctx("m1"),
    );
    const day = new Date(5);
    const created = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    expect(note.properties).toEqual({ title: "Hi", kind: "markdown", created, modified: 5 });
    expect(note.data).toEqual({ text: "# Hi", elements: [], files: {} });
  });

  it("falls back to now when neither the day nor `updated` is known", () => {
    const { note } = migrateNoteFile({ id: "m2", kind: "markdown", markdown: "" }, ctx("m2"));
    expect(note.properties).toMatchObject({ created: now, modified: now });
  });

  it("maps an interactive folder note", () => {
    const { note, dropped } = migrateNoteFile(
      {
        id: "i1",
        title: "Counter",
        kind: "interactive",
        creationDate: "2025-03-04",
        updated: 9,
        markdown: "",
        elements: [],
        files: {},
        interactive: {
          source: "export default () => <div />",
          meta: {
            description: "Counts",
            permissions: ["notes:write", "bogus"],
            component: { props: [{ name: "start", type: "number" }, { name: "1bad" }] },
          },
          assets: ["a.png"],
          state: { n: 1 },
        },
        blocks: { b1: { x: 1 } },
      },
      ctx("i1"),
    );
    expect(note.properties).toMatchObject({
      kind: "interactive",
      description: "Counts",
      "interactive:permissions": ["notes:write"],
    });
    expect(note.data).toEqual({
      source: "export default () => <div />",
      meta: { component: { props: [{ name: "start", type: "number" }] } },
      assets: ["a.png"],
    });
    expect(dropped).toEqual({ interactiveState: { n: 1 }, blocks: { b1: { x: 1 } } });
  });

  it("accepts a node.json with the source filled in", () => {
    const { note } = migrateNoteFile(
      { id: "i2", title: "T", kind: "interactive", updated: 1, meta: { description: "d" }, source: "x" },
      ctx("i2"),
    );
    expect(note.data).toEqual({ source: "x", meta: {} });
    expect(note.properties.description).toBe("d");
  });

  it("maps a OneNote link and a conflict copy", () => {
    const link = { siteUrl: "s", notebookId: "n", pageId: "p", revision: "r", baselineText: {}, lastSyncedAt: 42 };
    const { note } = migrateNoteFile(
      {
        id: "o1",
        title: "T (conflict)",
        kind: "markdown",
        updated: 100,
        markdown: "x",
        elements: [],
        files: {},
        oneNote: link,
        conflict: { of: "o0", source: "git", at: 99, summary: "both changed" },
      },
      ctx("o1"),
    );
    expect(note.properties["onenote:link"]).toEqual(link);
    expect(note.properties.conflict).toEqual({ of: "o0", source: "git", at: 99, summary: "both changed" });
  });

  it("moves old link-level conflict fields onto the conflict property", () => {
    const { note } = migrateNoteFile(
      {
        id: "o2",
        title: "T",
        kind: "markdown",
        updated: 100,
        markdown: "",
        oneNote: { pageId: "p", lastSyncedAt: 42, conflictOf: "o0", conflictSummary: "s" },
      },
      ctx("o2"),
    );
    expect(note.properties.conflict).toEqual({ of: "o0", source: "onenote", at: 42, summary: "s" });
    expect(note.properties["onenote:link"]).toEqual({ pageId: "p", lastSyncedAt: 42 });
  });

  it("moves the ai blob onto properties", () => {
    const { note } = migrateNoteFile(
      {
        id: "a1",
        title: "T",
        kind: "markdown",
        updated: 1,
        markdown: "",
        ai: { fingerprint: "fp", summary: "S", description: "D", terms: "t", tags: ["x"] },
      },
      ctx("a1"),
    );
    expect(note.properties).toMatchObject({
      summary: "S",
      description: "D",
      terms: "t",
      "ai-fingerprint": "fp",
      "ai-suggested": ["x"],
    });
  });

  it("throws descriptive errors on invalid input", () => {
    expect(() => migrateNoteFile("nope", ctx("x"))).toThrow(/not an object/);
    expect(() => migrateNoteFile({ id: "other", kind: "canvas" }, ctx("x"))).toThrow(/holds note other/);
    expect(() => migrateNoteFile({ id: "x", kind: "canvas", elements: {} }, ctx("x"))).toThrow(/elements/);
    expect(() => migrateNoteFile({ id: "x", properties: [] }, ctx("x"))).toThrow(/properties/);
    expect(() => migrateNoteFile({ version: 3, id: "x" }, ctx("x"))).toThrow(/unsupported version 3/);
  });
});

describe("version 2", () => {
  const file = {
    version: 2,
    id: "n1",
    properties: { title: "T", kind: "markdown", created: 1, modified: 2 },
    text: "hello",
  };

  it("reads as is", () => {
    const result = migrateNoteFile(file, ctx("n1"));
    expect(result.migrated).toBe(false);
    expect(result.note).toEqual({ id: "n1", properties: file.properties, data: { text: "hello" } });
  });

  it("round trips through noteToFile", () => {
    const { note } = migrateNoteFile(file, ctx("n1"));
    const written = noteToFile({ id: note.id, properties: note.properties, ...note.data });
    expect(written).toEqual(file);
    expect(migrateNoteFile(JSON.parse(JSON.stringify(written)), ctx("n1")).migrated).toBe(false);
  });

  it("drops undefined data and rejects the reserved version key", () => {
    expect(noteToFile({ id: "n", properties: {}, text: "a", extra: undefined })).toEqual({
      version: 2,
      id: "n",
      properties: {},
      text: "a",
    });
    expect(() => noteToFile({ id: "n", properties: {}, version: 1 })).toThrow(/reserved/);
  });

  it("rejects invalid files", () => {
    expect(() => migrateNoteFile({ ...file, properties: "x" }, ctx("n1"))).toThrow(/invalid/);
    expect(() => migrateNoteFile({ ...file, id: "zzz" }, ctx("n1"))).toThrow(/holds note zzz/);
    expect(() => migrateNoteFile({ ...file, id: "" }, ctx("n1"))).toThrow(/invalid/);
    expect(() => noteToFile({ id: "n", properties: {}, big: 10n })).toThrow(/cannot be written/);
  });
});
