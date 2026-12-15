import { describe, expect, it } from "vitest";
import { newImageElement } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { newNote, type Note } from "@itonox/notes";
import { binaryFile, fileId } from "@itonox/notes/testing";
import { propertyDefinitions, readProperty } from "@itonox/properties/model";
import { matchPropertyTerm, parsePropertyTerm } from "@itonox/properties/query";
import {
  attachmentCount,
  attachmentsProperty,
  registerNoteProperties,
  typeProperty,
} from "./noteProperties";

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

const matches = (note: Note, query: string) =>
  matchPropertyTerm(parsePropertyTerm(query)!, note);

describe("registerNoteProperties", () => {
  it("reads type and attachments and answers queries until disposed", () => {
    const dispose = registerNoteProperties();
    try {
      const board = canvas([image("a")], ["a"]);
      const text = newNote("markdown", "Text");
      const defs = propertyDefinitions();
      const type = defs.find((def) => def.id === typeProperty.id)!;
      const attachments = defs.find((def) => def.id === attachmentsProperty.id)!;
      expect(type).toMatchObject({ builtIn: true, source: "computed", showOnCard: false });
      expect(readProperty(board, type)).toBe("canvas");
      expect(readProperty(board, attachments)).toBe(1);
      expect(readProperty(text, attachments)).toBeUndefined();
      expect(matches(board, "type:canvas")).toBe(true);
      expect(matches(text, "type:canvas")).toBe(false);
      expect(matches(board, "attachments:>0")).toBe(true);
      expect(matches(text, "attachments:>0")).toBe(false);
    } finally {
      dispose();
    }
    expect(propertyDefinitions().some((def) => def.id === typeProperty.id)).toBe(false);
  });
});
