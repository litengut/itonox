import { describe, expect, it } from "vitest";
import type { Note } from "@itonox/notes";
import { builtIns } from "@itonox/properties/model";
import type { PropertyDefinition } from "@itonox/properties/types";
import {
  decodeState,
  encodeState,
  isBlockStateId,
  migrateSyncedState,
  readSyncedState,
  stateDefinition,
  stateProperty,
} from "../src/syncedState";

const note = (extra: Partial<Note>): Note => ({
  id: "n",
  title: "Note",
  kind: "markdown",
  updated: 1,
  markdown: "",
  elements: [],
  files: {},
  ...extra,
});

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

  it("moves state.json and block state into properties with fixed IDs", () => {
    const interactive = note({
      id: "i",
      kind: "interactive",
      interactive: {
        source: "",
        meta: {},
        state: { columns: ["a", "b"], filter: "open" },
      },
    });
    const markdown = note({
      id: "m",
      blocks: { meter: { count: 4 } },
      properties: { tags: ["x"] },
    });
    const moved = migrateSyncedState([interactive, markdown], builtIns)!;
    expect(moved.definitions).toContainEqual(stateDefinition("state/columns"));
    const [i, m] = moved.notes;
    expect(i.interactive).toEqual({ source: "", meta: {} });
    expect(i.properties).toEqual({
      "state/columns": 'json:["a","b"]',
      "state/filter": "open",
    });
    expect(m).not.toHaveProperty("blocks");
    expect(m.properties).toEqual({ tags: ["x"], "state/meter/count": "json:4" });
    // Nothing left to move.
    expect(migrateSyncedState(moved.notes, moved.definitions)).toBeNull();
  });

  it("keeps newer property values and state it cannot move", () => {
    const taken: PropertyDefinition = {
      id: "u1",
      key: "state/busy",
      name: "state/busy",
      type: "number",
    };
    const n = note({
      id: "i",
      kind: "interactive",
      properties: { "state/count": "json:9" },
      interactive: { source: "", meta: {}, state: { count: 1, busy: 2 } },
    });
    const moved = migrateSyncedState([n], [...builtIns, taken])!;
    const [i] = moved.notes;
    expect(i.properties).toEqual({ "state/count": "json:9" });
    expect(i.interactive?.state).toEqual({ busy: 2 });
    // Only unmovable state is left: nothing more to do.
    expect(migrateSyncedState(moved.notes, moved.definitions)).toBeNull();
  });
});
