import { expect, test } from "vitest";
import type { Note } from "@itonox/notes";
import { managedTags, stripManagedTags, type ManagedTagGroup } from "@itonox/tags/tagGroups";
import { NotebookTabs } from "lucide";
import { oneNoteGroupTags } from "../src/tags";

const group: ManagedTagGroup = {
  id: "onenote",
  name: "OneNote",
  icon: NotebookTabs,
  tags: oneNoteGroupTags,
  prefixes: ["onenote/"],
  owns: (note) => !!note.oneNote && note.kind !== "interactive",
};

test("collects the tags OneNote sync manages", () => {
  const note = {
    properties: { tags: ["onenote", "school", "math"] },
    oneNote: { notebookName: "School", groupPath: [], sectionName: "Math" },
  } as unknown as Note;
  const tags = oneNoteGroupTags([note, { properties: { tags: ["other"] } } as unknown as Note]);
  expect([...tags].sort()).toEqual(["math", "onenote", "onenote-conflict", "school"]);
});

test("strips OneNote sync tags while preserving plain topic tags", () => {
  const note = {
    kind: "canvas",
    properties: { tags: ["onenote", "26-12if-alk-notizbuch", "2---dynamische-datenstrukturen-(linear)"] },
    oneNote: {
      notebookName: "26 12IF ALK-Notizbuch",
      groupPath: [],
      sectionName: "2 - Dynamische Datenstrukturen (linear)",
    },
  } as unknown as Note;
  const managed = managedTags([note], [group]);
  const tags = [
    "onenote",
    "onenote/school/math",
    "26-12if-alk-notizbuch",
    "informatik",
    "2---dynamische-datenstrukturen-(linear)",
    "datenstrukturen",
  ];
  expect(stripManagedTags(tags, managed)).toEqual(["informatik", "datenstrukturen"]);
  // A synced page keeps them; an interactive note doesn't.
  expect(stripManagedTags(tags, managed, note)).toEqual(tags);
  expect(stripManagedTags(tags, managed, { ...note, kind: "interactive" } as Note)).toEqual([
    "informatik",
    "datenstrukturen",
  ]);
});
