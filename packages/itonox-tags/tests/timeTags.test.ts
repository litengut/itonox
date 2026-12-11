import { beforeEach, expect, test, vi } from "vitest";
import { type Note } from "@itonox/notes";
import { searchNotes } from "@itonox/tags/noteSearch";
import { sidebarTags } from "@itonox/tags/sidebarModel";
import { parseTagQuery } from "@itonox/tags/tagQuery";
import { noteTags } from "@itonox/tags/noteTags";
import { recordOpened, timeTags } from "@itonox/tags/timeTags";

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
});

// Wednesday, 9 December 2026, noon local time.
const now = new Date(2026, 11, 9, 12).getTime();
const day = 86_400_000;
const note = (id: string, updated: number) =>
  ({
    id,
    title: id,
    kind: "markdown",
    updated,
    markdown: "",
    tags: ["mathe"],
    elements: [],
    files: {},
  }) as Note;

test("buckets modified and opened times relative to now", () => {
  expect(timeTags(note("fresh", now - 3_600_000), now)).toEqual([
    "modified:today",
    "modified:this-week",
    "modified:this-month",
  ]);
  // Monday of the same week, two days ago.
  expect(timeTags(note("monday", now - 2 * day), now)).toEqual([
    "modified:this-week",
    "modified:this-month",
  ]);
  expect(timeTags(note("yesterday", now - day), now)).toContain(
    "modified:yesterday",
  );
  // Last week, still this month.
  expect(timeTags(note("old", now - 7 * day), now)).toEqual([
    "modified:this-month",
  ]);
  expect(timeTags(note("ancient", now - 60 * day), now)).toEqual([]);

  recordOpened("ancient", now - 30 * 60_000);
  expect(timeTags(note("ancient", now - 60 * day), now)).toEqual([
    "opened:today",
    "opened:this-week",
    "opened:this-month",
  ]);
});

test("opened:today works in search, sidebar queries and the tag list", () => {
  const recent = Date.now();
  const openedNote = note("opened-note", recent - 90 * day);
  const otherNote = note("other-note", recent - 90 * day);
  recordOpened(openedNote.id);

  const found = searchNotes([openedNote, otherNote], "opened:today");
  expect(found.map(({ note }) => note.id)).toEqual(["opened-note"]);
  expect(
    searchNotes([openedNote, otherNote], "opened:today mathe"),
  ).toHaveLength(1);

  const { match } = parseTagQuery("opened:today & mathe");
  expect(match!(new Set(noteTags(openedNote)))).toBe(true);
  expect(match!(new Set(noteTags(otherNote)))).toBe(false);

  const tag = sidebarTags([openedNote, otherNote], []).find(
    ({ tag }) => tag === "opened:today",
  );
  expect(tag?.automatic).toBe(true);
});
