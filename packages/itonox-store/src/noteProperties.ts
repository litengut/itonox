import { needsIndex, noteDateKey, noteDescription, noteKindLabels, noteKinds, noteSummary, type Note } from "@itonox/notes";
import { registerDerivedProperty } from "@itonox/tags/properties/model";
import { lastActivityAt } from "@itonox/tags/properties/sorting";
import type { PropertyDefinition, PropertyValue } from "@itonox/tags/properties/types";
import type { AppStore } from "./types";

export const typeProperty = {
  id: "type", name: "Type", type: "select",
  options: noteKinds.map(id => ({ id, name: noteKindLabels[id] })),
} as const;
export const attachmentsProperty = { id: "attachments", name: "Attachments", type: "number" } as const;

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

function aiIndexStatus(note: Note) {
  if (needsIndex(note)) return note.ai ? "stale" : "pending";
  return note.ai ? "indexed" : undefined;
}

type Field = Omit<PropertyDefinition, "key">;
type Reader = (note: Note) => PropertyValue | undefined;

export function registerNoteProperties() {
  const fields: [Field, Reader][] = [
    [typeProperty, note => note.kind],
    [attachmentsProperty, note => attachmentCount(note) || undefined],
    [{ id: "last-activity", name: "Last activity", type: "date" }, note => noteDateKey(lastActivityAt(note))],
    [{ id: "ai-description", name: "AI description", type: "text" }, noteDescription],
    [{ id: "ai-summary", name: "AI summary", type: "text" }, noteSummary],
    [{ id: "ai-indexed", name: "AI indexed", type: "date" },
      note => note.ai?.indexedAt ? noteDateKey(note.ai.indexedAt) : undefined],
    [{
      id: "ai-status", name: "AI status", type: "select",
      options: [
        { id: "indexed", name: "Indexed", color: "emerald-500" },
        { id: "stale", name: "Outdated", color: "amber-500" },
        { id: "pending", name: "Not indexed", color: "gray-400" },
      ],
    }, aiIndexStatus],
  ];
  return registerFields(fields);
}

export function registerWorkspaceProperties(app: Pick<AppStore, "spacesState">) {
  // Spaces are replaced on change. Build the reverse lookup once per snapshot.
  const membership = new WeakMap<ReturnType<AppStore["spacesState"]>, Map<string, Set<string>>>();
  function pinnedIn(note: Note) {
    const state = app.spacesState();
    let index = membership.get(state);
    if (!index) {
      index = new Map();
      for (const space of state.spaces) {
        for (const id of space.pinned) {
          if (!index.has(id)) index.set(id, new Set());
          index.get(id)!.add(space.name);
        }
      }
      membership.set(state, index);
    }
    const names = index.get(note.id);
    return names && [...names];
  }
  return registerFields([
    [{ id: "essential", name: "Essentials", type: "checkbox", source: "virtual" },
      note => app.spacesState().essentials.includes(note.id)],
    [{ id: "pinned-in", name: "Pinned in", type: "array", itemType: "text", source: "virtual" }, pinnedIn],
  ]);
}

function registerFields(fields: [Field, Reader][]) {
  const disposers = fields.map(([field, read]) => registerDerivedProperty({
    key: field.id, builtIn: true, showOnCard: false, hideWhenEmpty: true, ...field,
  }, read));
  return () => disposers.forEach(dispose => dispose());
}
