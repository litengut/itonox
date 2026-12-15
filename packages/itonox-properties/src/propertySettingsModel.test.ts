import { describe, expect, it } from "vitest";
import { newNote, type Note } from "@itonox/notes";
import {
  choiceKey,
  compatibleTypes,
  matchesQuery,
  optionsForValues,
  parseChoiceKey,
  sortDefinitions,
} from "./propertySettingsModel";
import type { PropertyDefinition, PropertyValue } from "./types";

const def = (patch: Partial<PropertyDefinition>): PropertyDefinition => ({
  id: "p",
  key: "p",
  name: "P",
  type: "text",
  ...patch,
});

const keys = (d: PropertyDefinition) => compatibleTypes(d).map(choiceKey);

describe("compatibleTypes", () => {
  it("lists the current type first", () => {
    expect(keys(def({ type: "number" }))[0]).toBe("number");
    expect(keys(def({ type: "array", itemType: "date" }))[0]).toBe("array:date");
  });

  it("never converts built-in or automatic properties", () => {
    expect(keys(def({ id: "tags", type: "multi-select", builtIn: true }))).toEqual([
      "multi-select",
    ]);
    expect(keys(def({ id: "created", type: "automatic", builtIn: true }))).toEqual([
      "automatic",
    ]);
  });

  it("offers text ↔ scalars, selects and lists", () => {
    expect(keys(def({ type: "text" }))).toEqual(
      expect.arrayContaining([
        "number",
        "date",
        "checkbox",
        "url",
        "select",
        "multi-select",
        "array:text",
      ]),
    );
    expect(keys(def({ type: "number" }))).toEqual([
      "number",
      "text",
      "select",
      "array:number",
    ]);
    expect(keys(def({ type: "checkbox" }))).not.toContain("select");
  });

  it("converts between selects and to text", () => {
    expect(keys(def({ type: "select" }))).toEqual([
      "select",
      "multi-select",
      "text",
      "array:text",
    ]);
    expect(keys(def({ type: "multi-select" }))).toEqual([
      "multi-select",
      "select",
      "array:text",
    ]);
  });

  it("converts lists to a single value of the item type", () => {
    expect(keys(def({ type: "array", itemType: "number" }))).toEqual([
      "array:number",
      "number",
      "array:text",
    ]);
    expect(keys(def({ type: "array", itemType: "text" }))).toContain("multi-select");
  });
});

describe("choice keys", () => {
  it("round-trips list item types", () => {
    expect(parseChoiceKey(choiceKey({ type: "array", itemType: "url" }))).toEqual({
      type: "array",
      itemType: "url",
    });
    expect(parseChoiceKey("select")).toEqual({ type: "select" });
  });
});

describe("optionsForValues", () => {
  const note = (value: PropertyValue): Note => ({
    ...newNote("markdown", ""),
    id: String(value),
    properties: { p: value },
  });

  it("keeps existing options and adds one per new distinct value", () => {
    let n = 0;
    const options = optionsForValues(
      def({ options: [{ id: "a", name: "Alpha" }] }),
      [note("alpha"), note("Beta"), note("beta "), note(" "), note(["Gamma", "Beta"])],
      () => `id${++n}`,
    );
    expect(options).toEqual([
      { id: "a", name: "Alpha" },
      { id: "id1", name: "Beta" },
      { id: "id2", name: "Gamma" },
    ]);
  });
});

describe("sortDefinitions and matchesQuery", () => {
  it("puts built-ins first in a fixed order, then custom by name", () => {
    const sorted = sortDefinitions([
      def({ id: "z", name: "Zeta" }),
      def({ id: "opened", builtIn: true, type: "automatic" }),
      def({ id: "a", name: "alpha" }),
      def({ id: "tags", builtIn: true, type: "multi-select" }),
      def({ id: "created", builtIn: true, type: "automatic" }),
    ]);
    expect(sorted.map((d) => d.id)).toEqual(["tags", "created", "opened", "a", "z"]);
  });

  it("matches names, keys, types and option names", () => {
    const status = def({
      name: "Status",
      key: "status",
      type: "select",
      options: [{ id: "1", name: "Done" }],
    });
    expect(matchesQuery(status, "stat")).toBe(true);
    expect(matchesQuery(status, "select done")).toBe(true);
    expect(matchesQuery(status, "number")).toBe(false);
    expect(matchesQuery(status, "  ")).toBe(true);
  });
});
