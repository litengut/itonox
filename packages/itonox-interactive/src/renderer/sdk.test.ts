import { describe, expect, it } from "vitest";
import { newNote, readTags, withTags } from "@itonox/notes";
import { createTestCatalog } from "@itonox/property-types/testing";
import { applyNoteChange, noteInfo } from "./sdk";

const { catalog } = createTestCatalog();

describe("interactive SDK tags", () => {
  const base = () => {
    const note = withTags(newNote("markdown", "Plan"), ["Work", "draft"]);
    return { ...note, properties: { ...note.properties, status: "open" } };
  };

  it("reads tags from properties", () => {
    expect(noteInfo(base()).tags).toEqual(["Work", "draft"]);
  });

  it("adds and removes plain tags while keeping other properties", () => {
    const next = applyNoteChange(base(), {
      addTags: ["research"],
      removeTags: ["DRAFT"],
    }, catalog);
    expect(readTags(next)).toEqual(["Work", "research"]);
    expect(next.properties?.status).toBe("open");
    expect(next).not.toHaveProperty("tags");
  });

  it("clears tags and leaves unchanged notes alone", () => {
    const note = base();
    expect(applyNoteChange(note, { addTags: ["work"] }, catalog)).toBe(note);
    const cleared = applyNoteChange(note, { tags: [] }, catalog);
    expect(readTags(cleared)).toEqual([]);
    expect(cleared.properties).toEqual({ status: "open" });
  });
});
