import type { ExcalidrawElement } from "@excalidraw/element/types";
import { newElementWith, newImageElement } from "@excalidraw/element";
import { expect, test } from "vitest";
import { type Note } from "@itonox/notes";
import { searchNotes } from "@itonox/query/noteSearch";
import { createTestCatalog } from "@itonox/property-types/testing";

const { catalog } = createTestCatalog();

function note(id: string, fields: Partial<Note> = {}): Note {
  return {
    id,
    title: id,
    kind: "markdown",
    markdown: "",
    updated: 0,
    creationDate: "2026-12-05",
    elements: [],
    files: {},
    ...fields,
  };
}

test("ranks literal matches first and finds all notes matching every term across fields", () => {
  const notes = [
    note("partial", { title: "Budgetary", markdown: "Café", updated: 2 }),
    note("exact", { title: "Budget", markdown: "Café" }),
    note("typo", { title: "Budjet", properties: { tags: ["travel/café"] }, updated: 3 }),
    note("missing", { title: "Budget" }),
  ];
  expect(searchNotes(notes, "cafe budget", catalog).map(({ note }) => note.id)).toEqual([
    "exact",
    "partial",
    "typo",
  ]);
  expect(searchNotes(notes, "cafe bugdet", catalog).map(({ note }) => note.id)).toEqual([
    "exact",
  ]);
  expect(searchNotes(notes, "bud", catalog)).toHaveLength(4);
  expect(searchNotes(notes, "cfe", catalog)).toHaveLength(0);
});

test("jumps to the strongest matching PDF page and skips deleted elements", () => {
  function page(id: string, pdfText: string, isDeleted = false) {
    const element = newImageElement({
      type: "image",
      x: 0,
      y: 0,
      customData: { pdfName: "Annual report.pdf", pdfText },
    });
    return newElementWith({ ...element, id }, { isDeleted });
  }
  const cover = page("cover", "Revenue");
  const appendix = page("appendix", "Revenue reconciliation");
  const canvas = note("canvas", {
    kind: "canvas",
    elements: [page("deleted", "Classified", true), cover, appendix],
  });
  expect(searchNotes([canvas], "reveneu reconsiliaton", catalog)[0]?.match).toBe(
    appendix,
  );
  expect(searchNotes([canvas], "annual", catalog)).toHaveLength(1);
  expect(searchNotes([canvas], "classifed", catalog)).toHaveLength(0);
});

test("keeps explicit filters exact and only searches current AI metadata", () => {
  const original = note("planning", {
    markdown: "Workshop",
    properties: { tags: ["work/launch"] },
  });
  const indexed = withAIIndex(
    original,
    { terms: "onboarding", summary: "Training materials", description: "" },
    [],
  );
  expect(
    searchNotes([indexed], "onboadring #launch created:2026-12-05", catalog),
  ).toHaveLength(1);
  // `date:` is the older name of `created:` and still works.
  expect(searchNotes([indexed], "date:2026-12-05", catalog)).toHaveLength(1);
  expect(searchNotes([indexed], "trainig #work/launch", catalog)).toHaveLength(1);
  expect(searchNotes([indexed], "trainig #luanch", catalog)).toHaveLength(0);
  expect(searchNotes([indexed], "created:2026-12-06", catalog)).toHaveLength(0);
  expect(
    searchNotes([{ ...indexed, markdown: "Changed" }], "onboadring", catalog),
  ).toHaveLength(0);
});

import { needsIndex, newNote, withAIIndex } from "@itonox/notes";

test("AI descriptions are searchable and stale notes need indexing", () => {
  const base = newNote("canvas", "Sketch");
  const fresh = withAIIndex(
    base,
    { terms: "", summary: "", description: "Kubernetes cluster topology" },
    [],
  );
  expect(needsIndex(fresh)).toBe(false);
  expect(searchNotes([fresh], "kubernetes", catalog)).toHaveLength(1);
  expect(needsIndex({ ...fresh, title: "Renamed" })).toBe(true);
  expect(needsIndex(newNote("canvas", "Empty"))).toBe(false);
});
