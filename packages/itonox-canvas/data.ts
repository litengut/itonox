import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { z } from "zod";

/** A canvas note's content fields. */
export type CanvasData = {
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Disk data is trusted only as far as the shape: Excalidraw restores and
 * repairs the elements themselves when a canvas opens.
 */
const elementsSchema = z.custom<readonly ExcalidrawElement[]>(
  (value) =>
    Array.isArray(value) &&
    value.every(
      (item) => isObject(item) && typeof item.id === "string" && typeof item.type === "string",
    ),
);

const filesSchema = z.custom<BinaryFiles>(
  (value) =>
    isObject(value) &&
    Object.values(value).every(
      (file) => isObject(file) && typeof file.dataURL === "string" && typeof file.mimeType === "string",
    ),
);

/** Untrusted disk data of a canvas note → its content fields. */
export function parseCanvasData(raw: unknown): CanvasData {
  const data = isObject(raw) ? raw : {};
  const elements = elementsSchema.safeParse(data.elements);
  const files = filesSchema.safeParse(data.files);
  return {
    elements: elements.success ? elements.data : [],
    files: files.success ? files.data : {},
  };
}

export const emptyCanvas = (): CanvasData => ({ elements: [], files: {} });

/** Text inside an element worth searching: its text, link and PDF fields. */
export function elementText(element: ExcalidrawElement) {
  const data = element.customData;
  return [
    "originalText" in element ? element.rawText || element.originalText : "",
    element.link,
    data?.pdfName,
    data?.pdfText,
    data?.pdfPage ? `page ${data.pdfPage}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** What full-text search matches in an element: its type, subtype and text. */
export function elementSearchText(element: ExcalidrawElement) {
  return [element.type, element.subtype, elementText(element)]
    .filter(Boolean)
    .join(" ");
}

export function canvasText(data: Pick<CanvasData, "elements">) {
  return data.elements
    .filter((element) => !element.isDeleted)
    .map(elementSearchText)
    .join("\n");
}

export function canvasPreview(data: Pick<CanvasData, "elements">) {
  return data.elements
    .filter((element) => !element.isDeleted)
    .map(elementText)
    .join("\n");
}

/** A canvas with at least one visible element. */
export function hasDrawing(data: Pick<CanvasData, "elements">) {
  return data.elements.some((element) => !element.isDeleted);
}
