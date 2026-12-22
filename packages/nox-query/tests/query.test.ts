import { describe, expect, it } from "vitest";
import { noteTitle, type Note } from "@nox/core/notes";
import { readTags } from "@nox/query/tags";
import { testNote } from "@nox/core/testing";
import { searchNotes } from "@nox/query/noteSearch";
import { valuesMatching } from "@nox/query/tagQuery";
import { parseUnifiedQuery } from "@nox/query/unifiedQuery";
import {
  matchPropertyTerm,
  parsePropertyTerms,
} from "@nox/query/query";
import type { PropertyValues, SavedProperty } from "@nox/core/properties";
import { createTestCatalog } from "@nox/property-types/testing";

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
  const { match, valid } = parseUnifiedQuery(query, catalog, { legacy: true });
  expect(valid).toBe(true);
  return [a, b, c]
    .filter((item) => match(item, new Set(readTags(item).map((t) => t.toLowerCase()))))
    .map(noteTitle);
};

describe("parsePropertyTerms", () => {
  const parse = (text: string) => parsePropertyTerms(text, catalog)?.terms[0];
  it("reads every term form", () => {
    expect(parse("has:deadline")).toMatchObject({ kind: "has" });
    expect(parse("resources:empty")).toMatchObject({ kind: "empty" });
    expect(parse("authors.length:>2")).toMatchObject({
      kind: "length",
      op: ">",
      value: 2,
    });
    expect(parse("priority:>=3")).toMatchObject({
      kind: "compare",
      op: ">=",
      value: "3",
    });
    expect(parse('status:"in progress"')).toMatchObject({
      value: "in progress",
    });
    expect(parse("unknown:x")).toBeUndefined();
    expect(parse("#project:alpha")).toBeUndefined();
    expect(parse("priority:")).toMatchObject({ kind: "has" });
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
    const { match } = parseUnifiedQuery("created:<2021-01-01", catalog, { legacy: true });
    expect(match(old, new Set())).toBe(true);
    expect(match(a, new Set())).toBe(false);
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

describe("matchPropertyTerm", () => {
  it("matches terms against a derived property", () => {
    const derived = parsePropertyTerms("derived:3", catalog)!.terms[0]!;
    expect(matchPropertyTerm(derived, c, catalog)).toBe(true);
    expect(matchPropertyTerm(derived, a, catalog)).toBe(false);
  });
});
