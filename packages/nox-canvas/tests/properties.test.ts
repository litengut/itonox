import { describe, expect, it } from "vitest";
import { newImageElement } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { Note } from "@nox/core/notes";
import { binaryFile, fileId, testNote } from "@nox/core/testing";
import { createTestCatalog } from "@nox/property-types/testing";
import { matchPropertyTerm, parsePropertyTerms } from "@nox/query/query";
import { attachmentCount, canvasProperties } from "../src/properties";

const image = (id: string, isDeleted = false): ExcalidrawElement => ({
  ...newImageElement({ type: "image", x: 0, y: 0, fileId: fileId(id) }),
  isDeleted,
});

function canvas(elements: ExcalidrawElement[], files: string[]): Note {
  return testNote(
    "board",
    { kind: "canvas", title: "Board" },
    {
      elements,
      files: Object.fromEntries(files.map((id) => [id, binaryFile(id)])),
    },
  );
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
    const note = testNote(
      "tool",
      { kind: "interactive", title: "Tool" },
      { source: "", meta: {}, assets: ["a.png", "b.csv", "a.png"] },
    );
    expect(attachmentCount(note)).toBe(2);
  });
});

describe("canvas properties", () => {
  it("reads attachments and answers queries", () => {
    const { catalog, dispose } = createTestCatalog({ contributions: canvasProperties });
    try {
      const board = canvas([image("a")], ["a"]);
      const text = testNote("text", { kind: "markdown", title: "Text" }, { text: "" });
      expect(catalog.read(board, "attachments")).toBe(1);
      expect(catalog.read(text, "attachments")).toBeUndefined();
      const matches = (note: Note, query: string) => {
        const term = parsePropertyTerms(query, catalog)?.terms[0];
        return !!term && matchPropertyTerm(term, note, catalog);
      };
      expect(matches(board, "attachments:>0")).toBe(true);
      expect(matches(text, "attachments:>0")).toBe(false);
    } finally {
      dispose();
    }
  });
});
