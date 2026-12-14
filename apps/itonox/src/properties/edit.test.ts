import { describe, expect, it } from "vitest";
import { parsePropertyTerm } from "./query";
import {
  cardBadges,
  moveItem,
  parseScalar,
  plainTags,
  projectedTagKeys,
  propertyFilterTerm,
} from "./edit";
import type { PropertyDefinition, PropertyValue } from "./types";

const status: PropertyDefinition = {
  id: "p1",
  key: "status",
  name: "Status",
  type: "select",
  showOnCard: true,
  options: [
    { id: "o1", name: "In progress" },
    { id: "o2", name: "Done" },
  ],
};
const score: PropertyDefinition = {
  id: "p2",
  key: "score",
  name: "Score",
  type: "number",
  showOnCard: true,
  hideWhenEmpty: false,
};
const tags: PropertyDefinition = {
  id: "tags",
  key: "tags",
  name: "Tags",
  type: "multi-select",
  builtIn: true,
  showOnCard: true,
};

describe("parseScalar", () => {
  it("validates each scalar type", () => {
    expect(parseScalar("number", "1,200.5")).toEqual({ ok: true, value: 1200.5 });
    expect(parseScalar("number", "abc").ok).toBe(false);
    expect(parseScalar("date", "2026-02-30").ok).toBe(false);
    expect(parseScalar("date", "2026-02-28")).toEqual({ ok: true, value: "2026-02-28" });
    expect(parseScalar("url", "example.com")).toEqual({
      ok: true,
      value: "https://example.com",
    });
    expect(parseScalar("url", "javascript:alert(1)").ok).toBe(false);
    expect(parseScalar("url", "nonsense").ok).toBe(false);
    expect(parseScalar("checkbox", "yes")).toEqual({ ok: true, value: true });
    expect(parseScalar("text", "  ")).toEqual({ ok: true, value: undefined });
  });
});

describe("moveItem", () => {
  it("keeps duplicates and clamps the target", () => {
    expect(moveItem(["a", "b", "a"], 0, 2)).toEqual(["b", "a", "a"]);
    expect(moveItem(["a", "b", "a"], 2, 0)).toEqual(["a", "a", "b"]);
    expect(moveItem(["a", "b"], 0, 9)).toEqual(["b", "a"]);
  });
});

describe("projected tags", () => {
  it("drops key:value tags owned by a custom select", () => {
    const keys = projectedTagKeys([status, tags, score]);
    expect(plainTags(["work", "Status:Done", "client:acme"], keys)).toEqual([
      "work",
      "client:acme",
    ]);
  });
});

describe("propertyFilterTerm", () => {
  it("quotes whole terms with spaces so the query parser reads them back", () => {
    const term = propertyFilterTerm("status", "In progress");
    expect(term).toBe('"status:In progress"');
    expect(parsePropertyTerm(term, [status])).toMatchObject({
      kind: "compare",
      value: "In progress",
    });
    expect(propertyFilterTerm("score", "3")).toBe("score:3");
  });
});

describe("cardBadges", () => {
  const values: Record<string, PropertyValue> = { p1: "o1" };
  const text = (def: PropertyDefinition, value: PropertyValue) =>
    def.options?.find((option) => option.id === value)?.name ?? String(value);

  it("shows configured properties, skips built-ins, marks empty ones", () => {
    const badges = cardBadges([tags, status, score], (def) => values[def.id], text);
    expect(badges.map((badge) => [badge.text, badge.filter, !!badge.empty])).toEqual([
      ["In progress", '"status:In progress"', false],
      ["—", undefined, true],
    ]);
  });

  it("respects hidden overview tags", () => {
    const hidden = new Set(["status:in progress"]);
    const badges = cardBadges(
      [status],
      (def) => values[def.id],
      text,
      (tag) => hidden.has(tag.toLowerCase()),
    );
    expect(badges).toEqual([]);
  });
});
