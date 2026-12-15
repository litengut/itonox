import { describe, expect, it } from "vitest";
import { newNote, type Note } from "@itonox/notes";
import { searchNotes } from "@itonox/query/noteSearch";
import { parseTagQuery, valuesMatching } from "@itonox/query/tagQuery";
import { builtIns, readTags } from "@itonox/properties/model";
import {
  emptyGroupKey,
  groupByProperty,
  matchPropertyTerm,
  parsePropertyTerm,
} from "@itonox/query/query";
import type { PropertyDefinition, PropertyValues } from "@itonox/properties/types";

const defs: PropertyDefinition[] = [
  ...builtIns,
  {
    id: "p-project",
    key: "project",
    name: "Project",
    type: "select",
    options: [
      { id: "o-beta", name: "Beta" },
      { id: "o-alpha", name: "Alpha" },
    ],
  },
  { id: "p-deadline", key: "deadline", name: "Deadline", type: "date" },
  { id: "p-priority", key: "priority", name: "Priority", type: "number" },
  { id: "p-archived", key: "archived", name: "Archived", type: "checkbox" },
  { id: "p-status", key: "status", name: "Status", type: "text" },
  { id: "p-authors", key: "authors", name: "Authors", type: "array", itemType: "text" },
  { id: "p-scores", key: "scores", name: "Scores", type: "array", itemType: "number" },
  {
    id: "p-resources",
    key: "resources",
    name: "Resources",
    type: "array",
    itemType: "url",
  },
];

function note(title: string, properties: PropertyValues = {}): Note {
  return { ...newNote("markdown", title), properties };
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
  const { match, error } = parseTagQuery(query, defs);
  expect(error).toBeNull();
  return [a, b, c]
    .filter((item) => match!(new Set(readTags(item).map((t) => t.toLowerCase())), item))
    .map(({ title }) => title);
};

describe("parsePropertyTerm", () => {
  it("reads every term form", () => {
    expect(parsePropertyTerm("has:deadline", defs)).toMatchObject({ kind: "has" });
    expect(parsePropertyTerm("resources:empty", defs)).toMatchObject({ kind: "empty" });
    expect(parsePropertyTerm("authors.length:>2", defs)).toMatchObject({
      kind: "length",
      op: ">",
      value: 2,
    });
    expect(parsePropertyTerm("priority:>=3", defs)).toMatchObject({
      kind: "compare",
      op: ">=",
      value: "3",
    });
    expect(parsePropertyTerm('status:"in progress"', defs)).toMatchObject({
      value: "in progress",
    });
    expect(parsePropertyTerm("unknown:x", defs)).toBeNull();
    expect(parsePropertyTerm("#project:alpha", defs)).toBeNull();
    expect(parsePropertyTerm("priority:", defs)).toBeNull();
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
    const old = { ...note("Old"), creationDate: "2020-05-01" };
    const { match } = parseTagQuery("created:<2021-01-01", defs);
    expect(match!(new Set(), old)).toBe(true);
    expect(match!(new Set(), a)).toBe(false);
  });

  it("gives a new note real values for the terms it can satisfy", () => {
    expect(
      valuesMatching("project:alpha & priority:>3 & has:deadline & archived:false", {}, defs),
    ).toEqual({ tags: [], properties: { "p-project": "o-alpha" } });
    expect(valuesMatching("work & priority:3 & authors:Ann", {}, defs)).toEqual({
      tags: ["work"],
      properties: { "p-priority": 3, "p-authors": ["Ann"] },
    });
    expect(valuesMatching("project:gamma", {}, defs).properties).toEqual({});
  });
});

describe("searchNotes with properties", () => {
  it("filters by property terms and keeps text search", () => {
    const titles = (query: string) =>
      searchNotes([a, b, c], query, defs)
        .map(({ note }) => note.title)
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
    const project = defs.find(({ id }) => id === "p-project")!;
    const groups = groupByProperty([a, b, c], project, (n, def) => n.properties?.[def.id]);
    expect(
      groups.map(({ label, items }) => [label, items.map(({ title }) => title)]),
    ).toEqual([
      ["Beta", ["B"]],
      ["Alpha", ["A"]],
      ["No Project", ["C"]],
    ]);
    expect(groups[0]!.initial).toBe("o-beta");
    expect(groups[2]!.key).toBe(emptyGroupKey);
  });

  it("puts a note in each of its array values once", () => {
    const authors = defs.find(({ id }) => id === "p-authors")!;
    const groups = groupByProperty([a], authors, (n, def) => n.properties?.[def.id]);
    expect(groups.map(({ label, initial }) => [label, initial])).toEqual([
      ["Alice", ["Alice"]],
      ["Bob", ["Bob"]],
    ]);
  });

  it("matches terms against a custom reader", () => {
    const priority = parsePropertyTerm("priority:3", defs)!;
    expect(matchPropertyTerm(priority, c, () => 3)).toBe(true);
  });
});
