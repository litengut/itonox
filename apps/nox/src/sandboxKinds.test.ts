import { expect, it } from "vitest";
import "./sandboxKinds";
import { fixtureElement, testNote } from "@itonox/core/testing";
import { createTestCatalog } from "@itonox/property-types/testing";
import { noteInfo, provideNoteSearch, queryNotes } from "@itonox/interactive/renderer/sdk";
import { searchNotes } from "@itonox/query/noteSearch";

it("previews and searches Markdown and canvas bodies in the isolated frame", () => {
  const { catalog, dispose } = createTestCatalog();
  try {
    provideNoteSearch(searchNotes);
    const notes = [
      testNote("a", { kind: "markdown" }, { text: "# Narwhal" }),
      testNote("b", { kind: "canvas" }, {
        elements: [fixtureElement({ id: "e", type: "text", originalText: "Narwhal" })],
        files: {},
      }),
    ];
    expect(notes.map((note) => noteInfo(note).text)).toEqual(["Narwhal", "Narwhal"]);
    expect(queryNotes(catalog, notes, "narwhal").map((note) => note.id).sort()).toEqual(["a", "b"]);
  } finally {
    dispose();
  }
});
