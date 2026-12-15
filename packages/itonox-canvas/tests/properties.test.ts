import { describe, expect, it } from "vitest";
import { newImageElement } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { newNote, type Note } from "@itonox/notes";
import { binaryFile, fileId } from "@itonox/notes/testing";
import { createTestCatalog } from "@itonox/property-types/testing";
import { matchPropertyTerm, parsePropertyTerm } from "@itonox/query/query";
import { attachmentCount, canvasProperties } from "../properties";

const image = (id: string, isDeleted = false): ExcalidrawElement => ({
  ...newImageElement({ type: "image", x: 0, y: 0, fileId: fileId(id) }),
  isDeleted,
});

function canvas(elements: ExcalidrawElement[], files: string[]): Note {
  return {
    ...newNote("canvas", "Board"),
    elements,
    files: Object.fromEntries(files.map((id) => [id, binaryFile(id)])),
  };
}

describe("attachmentCount", () => {
  it("counts files live elements reference, once each", () => {
    const note = canvas([image("a"), image("a"), image("b"), image("gone", true)], ["a", "b", "gone"]);
    expect(attachmentCount(note)).toBe(2);
  });

  it("ignores references to files the note doesn't hold and files nothing references", () => {
    expect(attachmentCount(canvas([image("missing")], ["orphan"]))).toBe(0);
  });

  it("counts an interactive note's assets", () => {
    const note = newNote("interactive", "Tool");
    note.interactive = { ...note.interactive!, assets: ["a.png", "b.csv", "a.png"] };
    expect(attachmentCount(note)).toBe(2);
  });
});

describe("canvas properties", () => {
  it("reads attachments and answers queries", () => {
    const { catalog, dispose } = createTestCatalog({ contributions: canvasProperties });
    try {
      const board = canvas([image("a")], ["a"]);
      const text = newNote("markdown", "Text");
      expect(catalog.read(board, "attachments")).toBe(1);
      expect(catalog.read(text, "attachments")).toBeUndefined();
      const matches = (note: Note, query: string) => {
        const term = parsePropertyTerm(query, catalog);
        return !!term && matchPropertyTerm(term, note, catalog);
      };
      expect(matches(board, "attachments:>0")).toBe(true);
      expect(matches(text, "attachments:>0")).toBe(false);
    } finally {
      dispose();
    }
  });
});
