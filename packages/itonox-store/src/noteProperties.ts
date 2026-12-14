import { noteKindLabels, noteKinds, type Note } from "@itonox/notes";
import { registerDerivedProperty } from "@itonox/tags/properties/model";
import type { PropertyDefinition } from "@itonox/tags/properties/types";

/**
 * Computed properties read from data every note already has: its kind
 * (`type:canvas`) and how many files it holds (`attachments:>0`). Nothing is
 * written to notes, so custom fields stay as they are.
 */
export const typeProperty: PropertyDefinition = {
  id: "type",
  key: "type",
  name: "Type",
  type: "select",
  // Option ids are the note kinds, so `type:canvas` matches by id or name.
  options: noteKinds.map((kind) => ({ id: kind, name: noteKindLabels[kind] })),
  icon: "Folder",
  builtIn: true,
  source: "computed",
  showOnCard: false,
  hideWhenEmpty: true,
};

export const attachmentsProperty: PropertyDefinition = {
  id: "attachments",
  key: "attachments",
  name: "Attachments",
  type: "number",
  icon: "Book",
  builtIn: true,
  source: "computed",
  showOnCard: false,
  hideWhenEmpty: true,
};

export function noteType(note: Note): string | undefined {
  return noteKinds.includes(note.kind) ? note.kind : undefined;
}

/**
 * Files a note holds: canvas files that a live element still references (a
 * deleted image keeps its file until the next save, so it is not counted),
 * and an interactive note's `assets/`.
 */
export function attachmentCount(note: Note): number {
  const fileIds = new Set<string>();
  for (const element of note.elements ?? []) {
    if (element.isDeleted || !("fileId" in element) || !element.fileId) continue;
    if (note.files?.[element.fileId]) fileIds.add(element.fileId);
  }
  const assets =
    note.kind === "interactive" ? new Set(note.interactive?.assets ?? []).size : 0;
  return fileIds.size + assets;
}

/** Registers the `type` and `attachments` properties; returns a disposer. */
export function registerNoteProperties(): () => void {
  // Notes are replaced on every change, so counts can be cached per object.
  const counts = new WeakMap<Note, number>();
  const disposers = [
    registerDerivedProperty(typeProperty, noteType),
    registerDerivedProperty(attachmentsProperty, (note) => {
      let count = counts.get(note);
      if (count === undefined) counts.set(note, (count = attachmentCount(note)));
      // No value when there is nothing, so the row hides like other empty ones.
      return count || undefined;
    }),
  ];
  return () => {
    for (const dispose of disposers.splice(0)) dispose();
  };
}
