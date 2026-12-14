import { expect, it } from "vitest";
import { newNote } from "@itonox/notes";
import { defaultSpaces } from "@itonox/core/spaces";
import { builtIns, propertyDefinitions, publishDefinitions, validDefinition } from "@itonox/properties/model";
import { parseTagQuery } from "@itonox/properties/tagQuery";
import { registerNoteProperties, registerWorkspaceProperties } from "./noteProperties";

it("keeps existing Type fields editable and exposes note kind under a separate key", () => {
  const dispose = registerNoteProperties();
  const custom = { id: "custom", name: "Type", key: "type", type: "text" } as const;
  const stored = [...builtIns, custom];
  try {
    publishDefinitions(stored);
    expect(validDefinition(custom, stored)).toBe(true);
    const note = { ...newNote("canvas", "Board"), properties: { custom: "Project" } };
    expect(parseTagQuery("type:Project & system-type:canvas").match?.(new Set(), note)).toBe(true);
    expect(propertyDefinitions().filter(def => def.key === "type")).toEqual([custom]);
  } finally {
    dispose();
    publishDefinitions(builtIns);
  }
});

it("reads current workspace membership without changing the note", () => {
  const note = newNote("markdown", "Task");
  const original = structuredClone(note);
  let state = defaultSpaces();
  const dispose = registerWorkspaceProperties({ spacesState: () => state });
  try {
    const { match } = parseTagQuery("essential:true & pinned-in:Work");
    expect(match?.(new Set(), note)).toBe(false);
    state = { ...state, essentials: [note.id], spaces: [{ ...state.spaces[0]!, name: "Work", pinned: [note.id] }] };
    expect(match?.(new Set(), note)).toBe(true);
    expect(note).toEqual(original);
  } finally {
    dispose();
  }
});
