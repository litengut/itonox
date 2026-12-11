import { describe, expect, it } from "vitest";
import type { OneNoteLink } from "@itonox/onenote-sync/types";
import { oneNoteParents } from "../src/oneNoteParents";

const link = (notebookName: string, groupPath: string[], sectionName: string) =>
  ({ notebookName, groupPath, sectionName }) as OneNoteLink;

describe("oneNoteParents", () => {
  it("nests sections in groups in notebooks", () => {
    const parents = oneNoteParents([
      link("ALK", ["Bib"], "Orga"),
      link("ALK", [], "Willkommen"),
      link("MUN", [], "Willkommen"),
      undefined,
    ]);
    expect(Object.fromEntries(parents)).toEqual({
      bib: ["alk"],
      orga: ["bib"],
      willkommen: ["alk", "mun"],
    });
  });
});
