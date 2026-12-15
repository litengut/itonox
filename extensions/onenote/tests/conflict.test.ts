import { expect, test } from "vitest";
import { conflictOf } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import { testNote } from "@itonox/core/testing";
import { migrateConflictLinks } from "../src/sync";

test("moves the old OneNote conflict fields to note.properties.conflict", () => {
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
  const note = testNote(
    "c",
    {
      kind: "canvas",
      title: "c",
      modified: 5,
      properties: {
        "onenote:link": { ...link, conflictOf: "o", conflictSummary: "why" },
      },
    },
    { elements: [], files: {} },
  );
  const [migrated] = migrateConflictLinks([note]);
  expect(conflictOf(migrated)).toEqual({
    of: "o",
    source: "onenote",
    at: 5,
    summary: "why",
  });
  expect(prop(migrated, "onenote:link")).toEqual(link);
});
