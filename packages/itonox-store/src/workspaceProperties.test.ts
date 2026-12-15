import { expect, it } from "vitest";
import { noteTab, pageTab, type SpacesState } from "@itonox/core/spaces";
import { testNote } from "@itonox/core/testing";
import { workspaceProperties } from "./workspaceProperties";

it("reads Essentials and pins by note key without matching a page of the same name", () => {
  const note = testNote("x", { kind: "markdown" }, { text: "" });
  const state = (key: string): SpacesState => ({
    version: 2,
    activeId: "work",
    essentials: [key],
    spaces: [{
      id: "work", name: "Work", icon: "Book", look: { theme: "night" },
      active: null, tabs: [], pinned: [key], preview: null,
    }],
  });
  let current = state(pageTab(note.id));
  const entries = workspaceProperties({ spacesState: () => current });
  const values = () => entries.map((entry) => "read" in entry ? entry.read(note) : undefined);
  expect(values()).toEqual([false, undefined]);
  current = state(noteTab(note.id));
  expect(values()).toEqual([true, ["Work"]]);
});
