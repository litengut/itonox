import { isKind, noteDateKey, type Note } from "@itonox/core/notes";
import type { PropertyContribution } from "@itonox/core/properties";
import { lastActivityAt } from "@itonox/query/sorting";

/** Files a canvas's live elements use, plus an interactive note's assets. */
export function attachmentCount(note: Note): number {
  const fileIds = new Set<string>();
  if (isKind(note, "canvas")) {
    for (const element of note.elements) {
      if (element.isDeleted || !("fileId" in element) || !element.fileId) continue;
      if (note.files[element.fileId]) fileIds.add(element.fileId);
    }
  }
  const assets = isKind(note, "interactive") ? new Set(note.assets ?? []).size : 0;
  return fileIds.size + assets;
}

/** Derived properties of canvases (and the notes that hold files). */
export const canvasProperties: readonly PropertyContribution[] = [
  {
    property: {
      id: "attachments",
      key: "attachments",
      name: "Attachments",
      type: { id: "number" },
      hideWhenEmpty: true,
    },
    read: (note) => attachmentCount(note) || undefined,
  },
  {
    property: {
      id: "last-activity",
      key: "last-activity",
      name: "Last activity",
      type: { id: "date" },
      hideWhenEmpty: true,
    },
    read: (note) => noteDateKey(lastActivityAt(note)),
  },
];
