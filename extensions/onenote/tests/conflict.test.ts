import { expect, test } from "vitest";
import { newNote } from "@itonox/notes";
import { migrateConflictLinks } from "../src/sync";

test("moves the old OneNote conflict fields to note.conflict", () => {
  const link = {
    siteUrl: "s",
    notebookId: "n",
    notebookName: "N",
    sectionPath: "p",
    sectionName: "S",
    groupPath: [],
    pageId: "p",
    revision: "",
    baselineText: {},
  };
  const note = {
    ...newNote("canvas", "c"),
    id: "c",
    updated: 5,
    oneNote: { ...link, conflictOf: "o", conflictSummary: "why" },
  };
  const [migrated] = migrateConflictLinks([note]);
  expect(migrated.conflict).toEqual({ of: "o", source: "onenote", at: 5, summary: "why" });
  expect(migrated.oneNote).toEqual(link);
});
