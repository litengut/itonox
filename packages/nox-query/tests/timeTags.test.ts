import { beforeEach, expect, test, vi } from "vitest";
import type { Note } from "@nox/core/notes";
import { searchNotes } from "@nox/query/noteSearch";
import { sidebarTags } from "@nox/properties/tags";
import { parseUnifiedQuery } from "@nox/query/unifiedQuery";
import { createTestCatalog } from "@nox/property-types/testing";
import { openedProperty } from "../src/extension";
import { inTimeBucket, recordOpened, timeBuckets } from "@nox/query/timeTags";

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
});

// Wednesday, 9 December 2026, noon local time.
const { catalog } = createTestCatalog({ contributions: [openedProperty] });
const now = new Date(2026, 11, 9, 12).getTime();
const day = 86_400_000;
const note = (id: string, updated: number) =>
  ({
    id,
    title: id,
    kind: "markdown",
    updated,
    markdown: "",
    properties: { tags: ["mathe"] },
    elements: [],
    files: {},
  }) as Note;

test("matches relative dates with Monday as the start of the week", () => {
  const buckets = (time: number) =>
    timeBuckets.filter(bucket => inTimeBucket(time, bucket, now));
  expect(buckets(now - 3_600_000)).toEqual(["today", "this-week", "this-month"]);
  expect(buckets(now - day)).toContain("yesterday");
  expect(buckets(now - 2 * day)).toEqual(["this-week", "this-month"]);
  expect(buckets(now - 3 * day)).toEqual(["this-month"]);
  expect(buckets(now - 60 * day)).toEqual([]);
});

test("opened:today works as a property filter and stays out of Tags", () => {
  const recent = Date.now();
  const openedNote = note("opened-note", recent - 90 * day);
  const otherNote = note("other-note", recent - 90 * day);
  recordOpened(openedNote.id);

  const found = searchNotes([openedNote, otherNote], "opened:today", catalog);
  expect(found.map(({ note }) => note.id)).toEqual(["opened-note"]);
  expect(
    searchNotes([openedNote, otherNote], "opened:today mathe", catalog),
  ).toHaveLength(1);

  const { match } = parseUnifiedQuery("opened:today & mathe", catalog, { legacy: true });
  expect(match(openedNote, new Set(["mathe"]))).toBe(true);
  expect(match(otherNote, new Set(["mathe"]))).toBe(false);

  const tag = sidebarTags([openedNote, otherNote], []).find(
    ({ name }) => name === "opened:today",
  );
  expect(tag).toBeUndefined();
});
