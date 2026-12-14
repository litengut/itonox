import { expect, test } from "vitest";
import type { Note } from "@itonox/notes";
import {
  isPlainTag,
  managedTags,
  managingGroup,
  parseTagGroups,
  stripManagedTags,
  tagEntryId,
  tagGroupOf,
  type ManagedTagGroup,
} from "../src/tagGroups";

/** A sync that tags its pages `synced` plus their folder. */
const sync: ManagedTagGroup = {
  id: "sync",
  name: "Sync",
  icon: [],
  tags: (notes) =>
    new Set([
      "synced",
      ...notes.flatMap((note) => ((note as { folder?: string }).folder ? [(note as { folder?: string }).folder!] : [])),
    ]),
  prefixes: ["synced/"],
  owns: (note) => !!(note as { folder?: string }).folder,
};
const page = { id: "p", properties: { tags: ["synced", "math"] }, folder: "math" } as unknown as Note;
const plain = { id: "n", properties: { tags: ["ideas"] } } as unknown as Note;

test("groups tags by normalized name", () => {
  expect(tagEntryId("Project:Alpha")).toBe("project:alpha");
  expect(tagEntryId("Ideas")).toBe("ideas");
});

test("finds the group managing a tag, exactly or by prefix", () => {
  const managed = managedTags([page, plain], [sync]);
  expect(managingGroup("Math", managed)?.id).toBe("sync");
  expect(managingGroup("synced/school/math", managed)?.id).toBe("sync");
  expect(managingGroup("ideas", managed)).toBeUndefined();
  expect(isPlainTag("ideas", managed)).toBe(true);
  expect(isPlainTag("synced", managed)).toBe(false);
});

test("strips managed tags except on notes their group owns", () => {
  const managed = managedTags([page, plain], [sync]);
  const tags = ["synced", "math", "informatik"];
  expect(stripManagedTags(tags, managed)).toEqual(["informatik"]);
  expect(stripManagedTags(tags, managed, plain)).toEqual(["informatik"]);
  expect(stripManagedTags(tags, managed, page)).toEqual(tags);
});

test("a user group wins over a managed group", () => {
  const groups = [{ id: "g", name: "School", members: ["math", "data:project"] }];
  const managed = managedTags([page], [sync]);
  expect(tagGroupOf("math", groups, managed)).toBe("g");
  expect(tagGroupOf("synced", groups, managed)).toBe("sync");
  expect(tagGroupOf("data:project", groups, managed)).toBe("g");
  expect(tagGroupOf("ideas", groups, managed)).toBeNull();
});

test("parses saved groups, dropping invalid ones and reserved ids", () => {
  expect(
    parseTagGroups(
      [
        { id: "a", name: " Work ", members: ["x", "x", 3] },
        { id: "a", name: "Duplicate" },
        { id: "sync", name: "Mine" },
        { id: "b", name: "  " },
        null,
      ],
      ["sync"],
    ),
  ).toEqual([{ id: "a", name: "Work", members: ["x"] }]);
});
