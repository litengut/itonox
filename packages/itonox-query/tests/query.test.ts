import { describe, expect, it } from "vitest";
import { noteTitle, type Note } from "@itonox/core/notes";
import { readTags } from "@itonox/query/tags";
import { testNote } from "@itonox/core/testing";
import { searchNotes } from "@itonox/query/noteSearch";
import { parseTagQuery, valuesMatching } from "@itonox/query/tagQuery";
import {
  emptyGroupKey,
  groupByProperty,
  matchPropertyTerm,
  parsePropertyTerm,
} from "@itonox/query/query";
import type { PropertyValues, SavedProperty } from "@itonox/core/properties";
import { createTestCatalog } from "@itonox/property-types/testing";

const user = (id: string, key: string, name: string, type: SavedProperty["type"]): SavedProperty => ({
  id,
  key,
  name,
  type,
  access: "editable",
  owner: "user",
});

const saved: SavedProperty[] = [
  user("p-project", "project", "Project", {
    id: "select",
    options: [
      { id: "o-beta", name: "Beta" },
      { id: "o-alpha", name: "Alpha" },
    ],
  }),
  user("p-deadline", "deadline", "Deadline", { id: "date" }),
  user("p-priority", "priority", "Priority", { id: "number" }),
  user("p-archived", "archived", "Archived", { id: "checkbox" }),
  user("p-status", "status", "Status", { id: "text" }),
  user("p-authors", "authors", "Authors", { id: "list", item: "text" }),
  user("p-scores", "scores", "Scores", { id: "list", item: "number" }),
  user("p-resources", "resources", "Resources", { id: "list", item: "url" }),
];

const { catalog } = createTestCatalog({
  saved,
  contributions: [
    {
      property: { id: "p-derived", key: "derived", name: "Derived", type: { id: "number" } },
      read: (note) => (noteTitle(note) === "C" ? 3 : undefined),
    },
  ],
});

function note(title: string, properties: PropertyValues = {}, created = Date.now()): Note {
  return testNote(title, { kind: "markdown", title, created, modified: created, properties }, { text: "" });
}

const a = note(
  "A",
  {
    tags: ["work"],
    "p-project": "o-alpha",
    "p-priority": 5,
    "p-deadline": "2026-12-20",
    "p-authors": ["Alice", "Bob", "Alice"],
    "p-scores": [80, 95],
    "p-status": "in progress",
  },
);
const b = note(
  "B",
  {
    "p-project": "o-beta",
    "p-priority": 2,
    "p-archived": true,
    "p-resources": ["https://x.y"],
  },
);
const c = note("C", { "p-archived": false });

const matching = (query: string) => {
  const { match, error } = parseTagQuery(query, catalog);
  expect(error).toBeNull();
  return [a, b, c]
    .filter((item) => match!(new Set(readTags(item).map((t) => t.toLowerCase())), item))
    .map(noteTitle);
};

describe("parsePropertyTerm", () => {
  it("reads every term form", () => {
    expect(parsePropertyTerm("has:deadline", catalog)).toMatchObject({ kind: "has" });
    expect(parsePropertyTerm("resources:empty", catalog)).toMatchObject({ kind: "empty" });
    expect(parsePropertyTerm("authors.length:>2", catalog)).toMatchObject({
      kind: "length",
      op: ">",
      value: 2,
    });
    expect(parsePropertyTerm("priority:>=3", catalog)).toMatchObject({
      kind: "compare",
      op: ">=",
      value: "3",
    });
    expect(parsePropertyTerm('status:"in progress"', catalog)).toMatchObject({
      value: "in progress",
    });
    expect(parsePropertyTerm("unknown:x", catalog)).toBeNull();
    expect(parsePropertyTerm("#project:alpha", catalog)).toBeNull();
    expect(parsePropertyTerm("priority:", catalog)).toBeNull();
  });
});

describe("tag queries with properties", () => {
  it("mixes plain tags and property terms", () => {
    expect(matching("#work")).toEqual(["A"]);
    expect(matching("work | project:beta")).toEqual(["A", "B"]);
    // `#` always means a plain tag, never a property.
    expect(matching("#project:alpha")).toEqual([]);
  });

  it("matches property values", () => {
    expect(matching("project:alpha")).toEqual(["A"]);
    expect(matching("project:Beta")).toEqual(["B"]);
    expect(matching("has:deadline")).toEqual(["A"]);
    expect(matching("priority:>3")).toEqual(["A"]);
    expect(matching("priority:<=2")).toEqual(["B"]);
    expect(matching("archived:false")).toEqual(["A", "C"]);
    expect(matching("archived:true")).toEqual(["B"]);
    expect(matching("authors:alice")).toEqual(["A"]);
    expect(matching("scores:>90")).toEqual(["A"]);
    expect(matching("authors.length:>2")).toEqual(["A"]);
    expect(matching("resources:empty")).toEqual(["A", "C"]);
    expect(matching("deadline:<2027-01-01")).toEqual(["A"]);
    expect(matching('status:"in progress"')).toEqual(["A"]);
    expect(matching('"status:in progress"')).toEqual(["A"]);
    expect(matching("tags:work")).toEqual(["A"]);
    expect(matching("priority:!=5 & !archived:true")).toEqual(["C"]);
  });

  it("matches automatic dates", () => {
    const old = note("Old", {}, new Date(2020, 4, 1, 12).getTime());
    const { match } = parseTagQuery("created:<2021-01-01", catalog);
    expect(match!(new Set(), old)).toBe(true);
    expect(match!(new Set(), a)).toBe(false);
  });

  it("gives a new note real values for the terms it can satisfy", () => {
    expect(
      valuesMatching("project:alpha & priority:>3 & has:deadline & archived:false", catalog),
    ).toEqual({ tags: [], properties: { "p-project": "o-alpha" } });
    expect(valuesMatching("work & priority:3 & authors:Ann", catalog)).toEqual({
      tags: ["work"],
      properties: { "p-priority": 3, "p-authors": ["Ann"] },
    });
    expect(valuesMatching("project:gamma", catalog).properties).toEqual({});
  });
});

describe("searchNotes with properties", () => {
  it("filters by property terms and keeps text search", () => {
    const titles = (query: string) =>
      searchNotes([a, b, c], query, catalog)
        .map(({ note }) => noteTitle(note))
        .sort();
    expect(titles("priority:>3")).toEqual(["A"]);
    expect(titles("archived:true")).toEqual(["B"]);
    expect(titles('status:"in progress" #work')).toEqual(["A"]);
    expect(titles("authors.length:>2 project:alpha")).toEqual(["A"]);
    expect(titles("resources:empty")).toEqual(["A", "C"]);
  });
});

describe("groupByProperty", () => {
  it("groups by option order, then notes without a value", () => {
    const project = catalog.get("p-project")!.property;
    const groups = groupByProperty([a, b, c], project, catalog);
    expect(
      groups.map(({ label, items }) => [label, items.map(noteTitle)]),
    ).toEqual([
      ["Beta", ["B"]],
      ["Alpha", ["A"]],
      ["No Project", ["C"]],
    ]);
    expect(groups[0]!.initial).toBe("o-beta");
    expect(groups[2]!.key).toBe(emptyGroupKey);
  });

  it("puts a note in each of its array values once", () => {
    const authors = catalog.get("p-authors")!.property;
    const groups = groupByProperty([a], authors, catalog);
    expect(groups.map(({ label, initial }) => [label, initial])).toEqual([
      ["Alice", ["Alice"]],
      ["Bob", ["Bob"]],
    ]);
  });

  it("matches terms against a derived property", () => {
    const derived = parsePropertyTerm("derived:3", catalog)!;
    expect(matchPropertyTerm(derived, c, catalog)).toBe(true);
    expect(matchPropertyTerm(derived, a, catalog)).toBe(false);
  });
});
