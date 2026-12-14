import { describe, expect, it } from "vitest";
import { newNote } from "@itonox/notes";
import { readTags, withTags } from "@itonox/tags/properties/model";
import { applyNoteChange, noteInfo } from "./sdk";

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
    });
    expect(readTags(next)).toEqual(["Work", "research"]);
    expect(next.properties?.status).toBe("open");
    expect(next).not.toHaveProperty("tags");
  });

  it("clears tags and leaves unchanged notes alone", () => {
    const note = base();
    expect(applyNoteChange(note, { addTags: ["work"] })).toBe(note);
    const cleared = applyNoteChange(note, { tags: [] });
    expect(readTags(cleared)).toEqual([]);
    expect(cleared.properties).toEqual({ status: "open" });
  });
});
