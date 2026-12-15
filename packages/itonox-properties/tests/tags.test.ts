import { expect, test } from "vitest";
import { testNote } from "@itonox/core/testing";
import { sidebarTags, tagLook } from "../src/tags";

const note = (tags: string[]) => testNote("note", { kind: "markdown", title: "Note", properties: { tags } });

test("lists every tag of the notes once, with its look", () => {
  const tags = sidebarTags([note(["work", "home"]), note(["Work"])], [
    { id: "work", name: "work", look: { color: "red-500", icon: "Flag" } },
  ]);
  expect(tags.map(({ name }) => name).sort()).toEqual(["home", "work"]);
  expect(tags.find(({ name }) => name === "work")).toMatchObject({ color: "red-500", icon: "Flag" });
});

test("falls back to a stable look for a tag without options", () => {
  expect(tagLook("Work", []).color).toBe(tagLook("work", []).color);
  expect(tagLook("work", []).icon).toBe("Tag");
});
