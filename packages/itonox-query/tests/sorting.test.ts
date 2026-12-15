import { describe, expect, it } from "vitest";
import { testNote } from "@itonox/core/testing";
import {
  groupByRelativeDate,
  lastActivityAt,
  sortByProperty,
  startOfLocalDay,
} from "@itonox/query/sorting";

describe("sortByProperty", () => {
  const items = [
    { id: "a", n: 2 },
    { id: "b", n: undefined },
    { id: "c", n: 5 },
    { id: "d", n: 2 },
  ];

  it("sorts descending by default, keeps ties in order, puts empty last", () => {
    expect(sortByProperty(items, (i) => i.n).map((i) => i.id)).toEqual([
      "c",
      "a",
      "d",
      "b",
    ]);
  });

  it("sorts ascending with empty values still last", () => {
    expect(sortByProperty(items, (i) => i.n, "asc").map((i) => i.id)).toEqual([
      "a",
      "d",
      "c",
      "b",
    ]);
  });

  it("does not mutate its input", () => {
    const copy = [...items];
    sortByProperty(items, (i) => i.n);
    expect(items).toEqual(copy);
  });
});

describe("lastActivityAt", () => {
  it("takes the later of last opened and modified", () => {
    const note = testNote("x", { kind: "markdown", modified: 100 });
    expect(lastActivityAt(note, { x: 250 })).toBe(250);
    expect(lastActivityAt(note, { x: 50 })).toBe(100);
    expect(lastActivityAt(note, {})).toBe(100);
  });
});

describe("groupByRelativeDate", () => {
  const now = new Date(2026, 2, 9, 15, 30);
  const today = startOfLocalDay(now);
  const yesterday = startOfLocalDay(now, -1);

  it("buckets by local calendar day and drops empty groups", () => {
    const stamps = [today + 1, today, today - 1, yesterday, yesterday - 1];
    expect(
      groupByRelativeDate(stamps, (t) => t, now).map((g) => [
        g.label,
        g.items.length,
      ]),
    ).toEqual([
      ["Today", 2],
      ["Yesterday", 2],
      ["Earlier", 1],
    ]);
    expect(groupByRelativeDate([today], (t) => t, now)).toEqual([
      { label: "Today", items: [today] },
    ]);
  });

  it("uses calendar midnight for yesterday, not 24 hours back", () => {
    expect(yesterday).toBe(new Date(2026, 2, 8).getTime());
  });
});
