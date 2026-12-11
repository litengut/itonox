import { expect, test } from "vitest";
import type { Note } from "@itonox/notes";
import {
  isOneNoteSyncTag,
  oneNoteGroupId,
  oneNoteGroupTags,
  parseTagGroups,
  stripOneNoteSyncTags,
  tagEntryId,
  tagGroupOf,
} from "../src/tagGroups";

test("groups data tags by name and plain tags by themselves", () => {
  expect(tagEntryId("Project:Alpha")).toBe("data:project");
  expect(tagEntryId("Ideas")).toBe("ideas");
});

test("collects the tags OneNote sync manages", () => {
  const note = {
    tags: ["onenote", "school", "math"],
    oneNote: { notebookName: "School", groupPath: [], sectionName: "Math" },
  } as unknown as Note;
  const tags = oneNoteGroupTags([note, { tags: ["other"] } as Note]);
  expect([...tags].sort()).toEqual(["math", "onenote", "onenote-conflict", "school"]);
});

test("strips OneNote sync tags while preserving plain topic tags", () => {
  const note = {
    tags: ["onenote", "26-12if-alk-notizbuch", "2---dynamische-datenstrukturen-(linear)"],
    oneNote: {
      notebookName: "26 12IF ALK-Notizbuch",
      groupPath: [],
      sectionName: "2 - Dynamische Datenstrukturen (linear)",
    },
  } as unknown as Note;
  const syncTags = oneNoteGroupTags([note]);
  expect(isOneNoteSyncTag("onenote", syncTags)).toBe(true);
  expect(isOneNoteSyncTag("onenote/school/math", syncTags)).toBe(true);
  expect(isOneNoteSyncTag("26-12if-alk-notizbuch", syncTags)).toBe(true);
  expect(isOneNoteSyncTag("informatik", syncTags)).toBe(false);
  expect(
    stripOneNoteSyncTags(
      [
        "onenote",
        "26-12if-alk-notizbuch",
        "informatik",
        "2---dynamische-datenstrukturen-(linear)",
        "datenstrukturen",
      ],
      syncTags,
    ),
  ).toEqual(["informatik", "datenstrukturen"]);
});

test("a user group wins over the built-in OneNote group", () => {
  const groups = [{ id: "g", name: "School", members: ["math", "data:project"] }];
  const oneNote = new Set(["onenote", "math", "school"]);
  expect(tagGroupOf("math", groups, oneNote)).toBe("g");
  expect(tagGroupOf("school", groups, oneNote)).toBe(oneNoteGroupId);
  expect(tagGroupOf("data:project", groups, oneNote)).toBe("g");
  expect(tagGroupOf("ideas", groups, oneNote)).toBeNull();
});

test("parses saved groups, dropping invalid ones and the reserved OneNote id", () => {
  expect(
    parseTagGroups([
      { id: "a", name: " Work ", members: ["x", "x", 3] },
      { id: "a", name: "Duplicate" },
      { id: oneNoteGroupId, name: "Mine" },
      { id: "b", name: "  " },
      null,
    ]),
  ).toEqual([{ id: "a", name: "Work", members: ["x"] }]);
});
