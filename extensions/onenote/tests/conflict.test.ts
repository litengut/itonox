import { expect, test } from "vitest";
import type { Note } from "@itonox/notes";
import { migrateConflictLinks } from "../src/sync";

test("moves the old OneNote conflict fields to note.conflict", () => {
  const note = {
    id: "c",
    updated: 5,
    oneNote: { pageId: "p", conflictOf: "o", conflictSummary: "why" },
  } as unknown as Note;
  const [migrated] = migrateConflictLinks([note]);
  expect(migrated.conflict).toEqual({ of: "o", source: "onenote", at: 5, summary: "why" });
  expect(migrated.oneNote).toEqual({ pageId: "p" });
});
