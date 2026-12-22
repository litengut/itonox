import { PenLine } from "lucide";
import type { NoteKindSpec } from "@nox/core/notes";
import {
  canvasPreview,
  canvasText,
  emptyCanvas,
  parseCanvasData,
} from "./data";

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
};
