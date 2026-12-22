import { describe, expect, it } from "vitest";
import type { Note } from "@nox/core/notes";
import type { PropertyValues } from "@nox/core/properties";
import { testNote } from "@nox/core/testing";
import {
  decodeState,
  encodeState,
  isBlockStateId,
  readSyncedState,
  stateProperty,
} from "../src/syncedState";

const note = (
  extra: {
    id?: string;
    kind?: string;
    properties?: PropertyValues;
  } & Record<string, unknown> = {},
): Note => {
  const { id = "n", kind = "markdown", properties, ...data } = extra;
  return testNote(id, { kind, title: "Note", modified: 1, properties }, data);
};

describe("synced state as properties", () => {
  it("round-trips any value through a text property", () => {
    for (const value of [
      3,
      true,
      "plain",
      "json:looks like json",
      "",
      "2026-12-31",
      null,
      [1, 2],
      { a: [{ b: 1 }] },
    ])
      expect(decodeState(encodeState(value))).toEqual(value);
    expect(encodeState("plain")).toBe("plain");
    expect(encodeState(3)).toBe("json:3");
    // Null stays storable once a key held a number.
    expect(encodeState(null)).toBe("json:null");
  });

  it("names properties so distinct keys and blocks never collide", () => {
    expect(stateProperty("columns")).toBe("state/columns");
    expect(stateProperty("title")).toBe("state/title");
    expect(stateProperty("count", "meter@1")).toBe("state/meter%401/count");
    const names = [
      stateProperty("a:b"),
      stateProperty("a-b"),
      stateProperty("Count"),
      stateProperty("count"),
      stateProperty("monthly-count", "budget"),
      stateProperty("count", "budget-monthly"),
      stateProperty("budget/count"),
      stateProperty("count", "budget"),
    ];
    expect(new Set(names).size).toBe(names.length);
  });

  it("finds a block's state by exact ownership", () => {
    expect(isBlockStateId(stateProperty("count", "budget"), "budget")).toBe(true);
    expect(isBlockStateId(stateProperty("count", "budget-monthly"), "budget")).toBe(false);
    expect(isBlockStateId("budget-limit", "budget")).toBe(false);
  });

  it("reads state back by key", () => {
    const n = note({
      properties: {
        [stateProperty("selectedProject")]: "x",
        [stateProperty("n", "b")]: "json:2",
        other: 1,
      },
    });
    expect(readSyncedState(n)).toEqual({ selectedProject: "x" });
    expect(readSyncedState(n, "b")).toEqual({ n: 2 });
  });
});
