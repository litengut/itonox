import type { ExcalidrawElement } from "@excalidraw/element/types";
import { expect, test } from "vitest";
import { indexInput, type Note } from "@itonox/notes";
import { searchNotes } from "@itonox/properties/noteSearch";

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
  expect(searchNotes(notes, "cafe budget").map(({ note }) => note.id)).toEqual([
    "exact",
    "partial",
    "typo",
  ]);
  expect(searchNotes(notes, "cafe bugdet").map(({ note }) => note.id)).toEqual([
    "exact",
  ]);
  expect(searchNotes(notes, "bud")).toHaveLength(4);
  expect(searchNotes(notes, "cfe")).toHaveLength(0);
});

test("jumps to the strongest matching PDF page and skips deleted elements", () => {
  function page(id: string, pdfText: string, isDeleted = false) {
    return {
      id,
      type: "image",
      isDeleted,
      customData: { pdfName: "Annual report.pdf", pdfText },
    } as unknown as ExcalidrawElement;
  }
  const cover = page("cover", "Revenue");
  const appendix = page("appendix", "Revenue reconciliation");
  const canvas = note("canvas", {
    kind: "canvas",
    elements: [page("deleted", "Classified", true), cover, appendix],
  });
  expect(searchNotes([canvas], "reveneu reconsiliaton")[0]?.match).toBe(
    appendix,
  );
  expect(searchNotes([canvas], "annual")).toHaveLength(1);
  expect(searchNotes([canvas], "classifed")).toHaveLength(0);
});

test("keeps explicit filters exact and only searches current AI metadata", () => {
  const original = note("planning", {
    markdown: "Workshop",
    properties: { tags: ["work/launch"] },
  });
  const indexed = {
    ...original,
    ai: {
      fingerprint: indexInput(original).fingerprint,
      terms: "onboarding",
      summary: "Training materials",
    },
  };
  expect(
    searchNotes([indexed], "onboadring #launch created:2026-12-05"),
  ).toHaveLength(1);
  // `date:` is the older name of `created:` and still works.
  expect(searchNotes([indexed], "date:2026-12-05")).toHaveLength(1);
  expect(searchNotes([indexed], "trainig #work/launch")).toHaveLength(1);
  expect(searchNotes([indexed], "trainig #luanch")).toHaveLength(0);
  expect(searchNotes([indexed], "created:2026-12-06")).toHaveLength(0);
  expect(
    searchNotes([{ ...indexed, markdown: "Changed" }], "onboadring"),
  ).toHaveLength(0);
});

import { mergeAITags, needsIndex, newNote } from "@itonox/notes";

test("AI tags merge without re-adding removed suggestions", () => {
  const note = {
    ...newNote("markdown", "Plan"),
    markdown: "roadmap",
    properties: { tags: ["work"] },
    ai: { fingerprint: "x", terms: "", tags: ["planning"] },
  };
  expect(
    mergeAITags(note, ["Planning", "Roadmap", "work"]),
  ).toEqual(["work", "roadmap"]);
});

test("AI descriptions are searchable and stale notes need indexing", () => {
  const base = newNote("canvas", "Sketch");
  const ai = { terms: "", description: "Kubernetes cluster topology" };
  const fresh = {
    ...base,
    ai: { ...ai, fingerprint: indexInput(base).fingerprint },
  };
  expect(needsIndex(fresh)).toBe(false);
  expect(searchNotes([fresh], "kubernetes")).toHaveLength(1);
  expect(needsIndex({ ...base, ai: { ...ai, fingerprint: "old" } })).toBe(true);
  expect(needsIndex(newNote("canvas", "Empty"))).toBe(false);
});
