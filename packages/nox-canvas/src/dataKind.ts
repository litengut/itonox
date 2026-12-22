import { PenLine } from "lucide";
import type { EmbedPart, NoteKindSpec, SearchHit, SearchPart } from "@nox/core/notes";
import {
  elementSearchText,
  canvasPreview,
  canvasText,
  elementText,
  emptyCanvas,
  parseCanvasData,
  type CanvasData,
} from "./data";

/** Elements whose text contains `query` (case-insensitive), as search hits. */
function searchCanvas(data: CanvasData, query: string): SearchHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return data.elements.flatMap((element): SearchHit[] => {
    if (element.isDeleted) return [];
    const text = elementText(element);
    return text.toLowerCase().includes(needle) ? [{ ref: element.id, text }] : [];
  });
}

/** The visible elements, each with the text full-text search matches in it. */
function canvasSearchParts(data: CanvasData): SearchPart[] {
  return data.elements.flatMap((element): SearchPart[] =>
    element.isDeleted
      ? []
      : [
          {
            ref: element.id,
            text: elementSearchText(element),
            at: { x: element.x, y: element.y },
          },
        ],
  );
}

/** Images (not PDF pages, whose text is already searchable) and the drawing as a whole. */
function canvasEmbedParts(data: CanvasData): EmbedPart[] {
  const parts: EmbedPart[] = [];
  const visible = data.elements.filter((element) => !element.isDeleted);
  for (const element of visible) {
    if (element.type !== "image" || !element.fileId) continue;
    if (element.customData?.pdfText) continue;
    const file = data.files?.[element.fileId];
    if (!file) continue;
    parts.push({ type: "image", ref: element.id, fileId: element.fileId, dataURL: file.dataURL });
  }
  parts.push({
    type: "ink",
    strokes: visible.filter((element) => element.type === "freedraw").length,
    signature: visible
      .filter((element) => element.type !== "image")
      .map((element) => `${element.id}:${element.version}`)
      .join(","),
  });
  return parts;
}

/** The canvas note kind: an Excalidraw scene. */
export const canvasDataKind: Omit<NoteKindSpec<"canvas">, "view"> = {
  kind: "canvas",
  label: "Canvas",
  untitled: "Untitled canvas",
  icon: PenLine,
  create: emptyCanvas,
  parse: parseCanvasData,
  text: canvasText,
  isEmpty: (data) => data.elements.every((element) => element.isDeleted),
  preview: canvasPreview,
  search: searchCanvas,
  searchParts: canvasSearchParts,
  embedParts: canvasEmbedParts,
};
