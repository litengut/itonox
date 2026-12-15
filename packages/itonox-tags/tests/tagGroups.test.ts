import { expect, test } from "vitest";
import { parseTagGroups, tagEntryId, tagGroupOf } from "../src/tagGroups";

test("groups tags by normalized name", () => {
  expect(tagEntryId("Project:Alpha")).toBe("project:alpha");
  expect(tagEntryId("Ideas")).toBe("ideas");
});

test("finds the user group a tag is in", () => {
  const groups = [{ id: "g", name: "School", members: ["math", "data:project"] }];
  expect(tagGroupOf("math", groups)).toBe("g");
  expect(tagGroupOf("data:project", groups)).toBe("g");
  expect(tagGroupOf("ideas", groups)).toBeNull();
});

test("parses saved groups, dropping invalid and duplicate ones", () => {
  expect(
    parseTagGroups([
      { id: "a", name: " Work ", members: ["x", "x", 3] },
      { id: "a", name: "Duplicate" },
      { id: "b", name: "  " },
      null,
    ]),
  ).toEqual([{ id: "a", name: "Work", members: ["x"] }]);
});
