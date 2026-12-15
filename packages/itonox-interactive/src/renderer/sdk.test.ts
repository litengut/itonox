import { sandboxProperties } from "./propertySnapshot";
import { describe, expect, it } from "vitest";
import { readTags, withTags } from "@itonox/query/tags";
import { testNote } from "@itonox/core/testing";
import { createTestCatalog } from "@itonox/property-types/testing";
import { applyNoteChange, noteInfo } from "./sdk";

const { catalog } = createTestCatalog();

describe("interactive SDK tags", () => {
  const base = () =>
    withTags(
      testNote("plan", { kind: "markdown", title: "Plan", properties: { status: "open" } }, { text: "" }),
      ["Work", "draft"],
    );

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
    expect(cleared.properties).toMatchObject({ status: "open" });
    expect(cleared.properties.tags).toBeUndefined();
  });
});

it("excludes hidden and unregistered sync data from the frame", () => {
  const shared = { kind: "interactive", title: "Test", tags: ["task"], "interactive:permissions": ["notes:write"] };
  expect(sandboxProperties(catalog, {
    ...shared,
    conflict: { of: "x", at: 1, source: "git" },
    "onenote:link": { siteUrl: "private", baselineText: { a: "hidden" } },
  })).toEqual(shared);
});
