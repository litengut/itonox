import { newElement, newElementWith, newFreeDrawElement, newImageElement } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { beforeAll, expect, test } from "vitest";
import { points } from "@nox/core/extensions";
import { testNote } from "@nox/core/testing";
import { createTestCatalog } from "@nox/property-types/testing";
import { searchNotes } from "@nox/query/noteSearch";
import { resultSnippet } from "@nox/query/pipeline";
import { semanticChunks } from "@nox/query/semantic";
import { canvasDataKind } from "../src/dataKind";

beforeAll(() => {
  points.noteKinds.register({ ...canvasDataKind, view: () => null });
});

const text = (id: string, x: number, y: number, value: string, isDeleted = false) =>
  ({
    ...newElement({ type: "rectangle", x, y }),
    type: "text",
    text: value,
    originalText: value,
    id,
    isDeleted,
  }) as unknown as ExcalidrawElement;

const image = (id: string, fileId: string, customData?: Record<string, unknown>) =>
  ({ ...newImageElement({ type: "image", x: 0, y: 900, fileId: fileId as never, customData }), id }) as ExcalidrawElement;

const stroke = (id: string) =>
  ({ ...newFreeDrawElement({ type: "freedraw", x: 0, y: 700, points: [[0, 0], [1, 1]] } as never), id }) as ExcalidrawElement;

const big = "data:image/png;base64," + "A".repeat(25_000);

function canvas(elements: ExcalidrawElement[], files: Record<string, { dataURL: string }> = {}) {
  return testNote("c", { kind: "canvas", title: "Plan", created: 1, modified: 2 }, {
    elements,
    files,
  });
}

test("search parts are the visible elements with their position", () => {
  const note = canvas([text("a", 4, 5, "Hello"), text("gone", 0, 0, "Hidden", true)]);
  expect(canvasDataKind.searchParts!(note as never)).toEqual([
    { ref: "a", text: "text Hello", at: { x: 4, y: 5 } },
  ]);
});

test("a search focuses the strongest part and snippets its text", () => {
  const { catalog } = createTestCatalog();
  const note = canvas([text("cover", 0, 0, "Revenue"), text("appendix", 0, 50, "Revenue reconciliation")]);
  const [hit] = searchNotes([note], "reveneu reconsiliaton", catalog);
  expect(hit?.match?.ref).toBe("appendix");
  expect(resultSnippet(hit!)).toBe("text Revenue reconciliation");
});

test("semantic chunks read text in reading order and embed images and ink", () => {
  const files = {
    big: { dataURL: big },
    small: { dataURL: "data:image/png;base64,AAAA" },
    pdf: { dataURL: big },
  };
  const note = canvas(
    [
      text("right", 300, 10, "Right"),
      text("left", 10, 12, "Left"),
      image("i1", "big"),
      image("i2", "big"),
      image("i3", "small"),
      image("i4", "pdf", { pdfText: "page text" }),
      stroke("s1"),
      stroke("s2"),
      stroke("s3"),
    ],
    files,
  );
  const chunks = semanticChunks(note);
  const body = chunks.find((chunk) => "text" in chunk && chunk.elementId);
  expect(body && "text" in body && body.text).toContain("text Left\ntext Right");
  expect(body && "elementId" in body && body.elementId).toBe("left");
  expect(chunks.filter((chunk) => "fileId" in chunk)).toEqual([
    { key: "f:big", elementId: "i1", fileId: "big", dataURL: big },
  ]);
  expect(chunks.some((chunk) => "ink" in chunk)).toBe(true);
});

test("an edit that leaves a drawing alone keeps its chunk keys", () => {
  const a = text("a", 0, 0, "Same");
  const before = semanticChunks(canvas([a]));
  const after = semanticChunks(canvas([newElementWith(a, {})]));
  expect(after.map((chunk) => chunk.key)).toEqual(before.map((chunk) => chunk.key));
});
