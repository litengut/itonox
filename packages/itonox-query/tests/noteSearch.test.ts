import type { ExcalidrawElement } from "@excalidraw/element/types";
import { newElementWith, newImageElement } from "@excalidraw/element";
import { expect, test } from "vitest";
import { canvasText, emptyCanvas, type CanvasData } from "@itonox/canvas/data";
import { points } from "@itonox/core/extensions";
import { assembleNote, type Note } from "@itonox/core/notes";
import { withProp, type PropertyValues } from "@itonox/core/properties";
import { testNote } from "@itonox/core/testing";
import { searchNotes } from "@itonox/query/noteSearch";
import { createTestCatalog } from "@itonox/property-types/testing";
import { needsIndex, withAIIndex } from "@itonox/agent/aiIndex";

points.noteKinds.register({
  kind: "markdown",
  label: "Markdown",
  untitled: "Untitled note",
  icon: [],
  create: () => ({ text: "" }),
  parse: () => ({ text: "" }),
  text: (data: { text: string }) => data.text,
  view: () => null,
});
points.noteKinds.register({
  kind: "canvas",
  label: "Canvas",
  untitled: "Untitled canvas",
  icon: [],
  create: emptyCanvas,
  parse: emptyCanvas,
  text: (data: CanvasData) => canvasText(data),
  view: () => null,
});

const { catalog } = createTestCatalog();
const dec5 = new Date(2026, 11, 5, 12).getTime();

function note(
  id: string,
  fields: {
    title?: string;
    kind?: "markdown" | "canvas";
    text?: string;
    modified?: number;
    elements?: readonly ExcalidrawElement[];
    properties?: PropertyValues;
  } = {},
): Note {
  const kind = fields.kind ?? "markdown";
  const data =
    kind === "canvas"
      ? { elements: fields.elements ?? [], files: {} }
      : { text: fields.text ?? "" };
  return testNote(
    id,
    {
      kind,
      title: fields.title ?? id,
      created: dec5,
      modified: fields.modified ?? 0,
      properties: fields.properties,
    },
    data,
  );
}

test("ranks literal matches first and finds all notes matching every term across fields", () => {
  const notes = [
    note("partial", { title: "Budgetary", text: "Café", modified: 2 }),
    note("exact", { title: "Budget", text: "Café" }),
    note("typo", { title: "Budjet", properties: { tags: ["travel/café"] }, modified: 3 }),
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
    text: "Workshop",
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
    searchNotes(
      [assembleNote(indexed.id, indexed.properties, { text: "Changed" })],
      "onboadring",
      catalog,
    ),
  ).toHaveLength(0);
});

test("AI descriptions are searchable and stale notes need indexing", () => {
  const base = note("sketch", { kind: "canvas", title: "Sketch" });
  const fresh = withAIIndex(
    base,
    { terms: "", summary: "", description: "Kubernetes cluster topology" },
    [],
  );
  expect(needsIndex(fresh)).toBe(false);
  expect(searchNotes([fresh], "kubernetes", catalog)).toHaveLength(1);
  expect(needsIndex(withProp(fresh, "title", "Renamed"))).toBe(true);
  expect(needsIndex(note("empty", { kind: "canvas", title: "Empty" }))).toBe(false);
});
