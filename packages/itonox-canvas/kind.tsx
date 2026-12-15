/** @jsxImportSource @solidjs/web */
import { PenLine } from "lucide";
import type { NoteKindSpec, SearchHit } from "@itonox/core/notes";
import { Canvas } from "./Canvas";
import {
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

/** The canvas note kind: an Excalidraw scene. */
export const canvasKind: NoteKindSpec<"canvas"> = {
  kind: "canvas",
  label: "Canvas",
  untitled: "Untitled canvas",
  icon: PenLine,
  create: emptyCanvas,
  parse: parseCanvasData,
  text: canvasText,
  preview: canvasPreview,
  search: searchCanvas,
  view: (props) => <Canvas active={props.active} />,
};
