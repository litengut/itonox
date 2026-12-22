import { expect, test } from "vitest";
import type { SyncLink } from "@nox/core/extensions";
import { conflictOf, type Note } from "@nox/core/notes";
import { prop } from "@nox/core/properties";
import { testNote } from "@nox/core/testing";
import { keepBoth, resolveConflict, resolvedTitle } from "@nox/workspace/conflictResolution";
import { oneNoteSyncLink } from "../src/syncLink";

const links: SyncLink[] = [oneNoteSyncLink];
const link = (revision: string, lastSyncedAt?: number) => ({
  siteUrl: "s",
  notebookId: "n",
  notebookName: "N",
  sectionPath: "p",
  sectionName: "S",
  groupPath: [],
  pageId: "page",
  revision,
  baselineText: {},
  ...(lastSyncedAt === undefined ? {} : { lastSyncedAt }),
});

const original = testNote(
  "o",
  {
    kind: "canvas",
    title: "Plan",
    modified: 10,
    properties: { "onenote:link": link("rev-local", 1), tags: ["onenote"] },
  },
  { elements: [{ id: "local" }], files: {} },
);
const copy = testNote(
  "c",
  {
    kind: "canvas",
    title: "Plan (OneNote conflict)",
    modified: 20,
    properties: {
      "onenote:link": link("rev-remote", 2),
      conflict: { of: "o", source: "onenote", at: 20 },
      tags: ["onenote", "x"],
    },
  },
  { elements: [{ id: "remote" }], files: {} },
);
const other = testNote("z", { kind: "markdown", title: "Other" }, { text: "hi" });
const notes = [original, copy, other];

test("keeping this (the original) drops the copy and changes nothing else", () => {
  const result = resolveConflict(notes, copy, original, "original", links, 99);
  expect(result).toEqual([original, other]);
});

test("keeping the other version moves the copy's content and link under the original's id", () => {
  const result = resolveConflict(notes, copy, original, "copy", links, 99);
  expect(result.map((n) => n.id)).toEqual(["o", "z"]);
  const kept = result[0] as Note & { elements: unknown };
  expect(kept.elements).toEqual([{ id: "remote" }]);
  expect(kept.properties).toEqual({
    title: "Plan",
    kind: "canvas",
    created: 0,
    modified: 99,
    tags: ["onenote", "x"],
    "onenote:link": { ...link("rev-remote", 2), lastSyncedAt: 99 },
  });
  expect(conflictOf(kept)).toBeUndefined();
  expect(result[1]).toBe(other);
});

test("a copy without a link keeps the original's link", () => {
  const { "onenote:link": _l, ...props } = copy.properties;
  const bare = { ...copy, properties: props };
  const kept = resolveConflict([original, bare], bare, original, "copy", links, 99)[0];
  expect(prop(kept, "onenote:link")).toEqual(link("rev-local", 1));
});

test("without an original the copy becomes the note, titled and unmarked", () => {
  const result = resolveConflict([copy, other], copy, undefined, "copy", links, 99);
  expect(result).toHaveLength(2);
  const promoted = result[1];
  expect(promoted.id).toBe("c");
  expect(prop(promoted, "title")).toBe("Plan");
  expect(conflictOf(promoted)).toBeUndefined();
  expect(prop(promoted, "onenote:link")).toEqual(link("rev-remote", 2));
});

test("keep both turns the copy into a separate, unlinked note", () => {
  const result = keepBoth(notes, "c", links);
  expect(result[0]).toBe(original);
  expect(result[2]).toBe(other);
  const separate = result[1];
  expect(prop(separate, "title")).toBe("Plan (Copy)");
  expect(conflictOf(separate)).toBeUndefined();
  expect(prop(separate, "onenote:link")).toBeUndefined();
  expect(prop(separate, "tags")).toEqual(["onenote", "x"]);
});

test("titles lose generic and source-specific copy suffixes", () => {
  expect(resolvedTitle(copy, links)).toBe("Plan");
  const generic = { ...copy, properties: { ...copy.properties, title: "Plan (conflict copy)" } };
  expect(resolvedTitle(generic, links)).toBe("Plan");
  expect(resolvedTitle(copy, [])).toBe("Plan (OneNote conflict)");
});
