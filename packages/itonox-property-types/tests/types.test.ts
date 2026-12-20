import { expect, onTestFinished, test, vi } from "vitest";
// Exercise Solid's client scheduler: a definition applies as soon as it is saved.
vi.mock("solid-js", async () => ({
  ...(await vi.importActual<typeof import("solid-js")>("solid-js")),
  ...(await import("@solidjs/signals")),
}));

import type { PropertyType } from "@itonox/core/properties";
import { createTestCatalog } from "../src/testing";
import { defaultTagColor, loadTagColor, tagColorName, tagForeground, tagPalette } from "../src/look";
import { moveItem, parseInput } from "../src/scalars";
import { set as setType } from "../src/set";

test("parses each scalar kind from typed text", () => {
  expect(parseInput("number", "1,200.5")).toEqual({ ok: true, value: 1200.5 });
  expect(parseInput("number", "abc").ok).toBe(false);
  expect(parseInput("date", "2026-02-30").ok).toBe(false);
  expect(parseInput("date", "2026-02-28")).toEqual({ ok: true, value: "2026-02-28" });
  expect(parseInput("url", "example.com")).toEqual({ ok: true, value: "https://example.com" });
  expect(parseInput("url", "javascript:alert(1)").ok).toBe(false);
  expect(parseInput("checkbox", "yes")).toEqual({ ok: true, value: true });
  expect(parseInput("text", "  ")).toEqual({ ok: true, value: undefined });
});

test("moves list items, keeping duplicates", () => {
  expect(moveItem(["a", "b", "a"], 0, 2)).toEqual(["b", "a", "a"]);
  expect(moveItem(["a", "b", "a"], 2, 0)).toEqual(["a", "a", "b"]);
});

test("offers every shade and loads current and legacy colors", () => {
  expect(tagPalette).toHaveLength(26 * 11);
  expect(tagColorName("sky-500")).toBe("Sky 500");
  expect(loadTagColor("Sky")).toBe("sky-500");
  expect(loadTagColor("chartreuse-500")).toBeUndefined();
  expect(tagForeground("yellow-100")).toBe("text-black");
  expect(tagForeground("blue-800")).toBe("text-white");
  expect(defaultTagColor("Work")).toBe(defaultTagColor("work"));
});

test("each built-in type validates, prints and compares its values", () => {
  const { catalog, dispose } = createTestCatalog();
  onTestFinished(dispose);
  const number: PropertyType = { id: "number" };
  expect(catalog.parse(number, 3)).toBe(3);
  expect(catalog.parse(number, "3")).toBeUndefined();
  expect(catalog.parse({ id: "date" }, "2026-02-30")).toBeUndefined();
  expect(catalog.parse({ id: "list", item: "number" }, [1, "x"])).toBeUndefined();
  expect(catalog.parse({ id: "list", item: "number" }, [1, 2])).toEqual([1, 2]);
  const select: PropertyType = { id: "select", options: [{ id: "a", name: "Alpha" }] };
  expect(catalog.parse(select, "a")).toBe("a");
  expect(catalog.parse(select, "b")).toBeUndefined();
  expect(catalog.toText(select, "a")).toBe("Alpha");
  expect(catalog.compare(number, 1, 2)).toBeLessThan(0);
});

test("a set keeps each value once and changes from a list without duplicates", () => {
  const { catalog, dispose } = createTestCatalog();
  onTestFinished(dispose);
  const set: PropertyType = { id: "set", item: "text" };
  expect(catalog.parse(set, ["a", "b", "a"])).toEqual(["a", "b"]);
  expect(catalog.parse(set, ["a", 1])).toBeUndefined();
  expect(catalog.toText(set, ["a", "b"])).toBe("a, b");
  expect(
    setType.convert?.(["x", "y", "x"], { id: "list", item: "text" }, { id: "set", item: "text" }),
  ).toEqual(["x", "y"]);
});

test("a defined property can be found and changed to another type", () => {
  const { catalog, dispose } = createTestCatalog();
  onTestFinished(dispose);
  const created = catalog.define({ name: "Score", type: { id: "number" } });
  expect(catalog.resolve("score")?.property.id).toBe(created.id);
  catalog.redefine({ ...created, type: { id: "text" } });
  expect(catalog.get(created.id)?.property.type.id).toBe("text");
});
