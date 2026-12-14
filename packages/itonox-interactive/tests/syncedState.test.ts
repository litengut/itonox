import { describe, expect, it } from "vitest";
import type { Note } from "@itonox/notes";
import { builtIns } from "@itonox/properties/model";
import {
  decodeState,
  encodeState,
  migrateSyncedState,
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
  it("round-trips any value through a property value", () => {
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
    expect(encodeState(3)).toBe(3);
    expect(encodeState("plain")).toBe("plain");
    expect(typeof encodeState({ a: 1 })).toBe("string");
    // A date-looking string stays text-typed rather than pinning a date type.
    expect(encodeState("2026-12-31")).toBe('json:"2026-12-31"');
  });

  it("names properties after the key, per block inside blocks", () => {
    expect(stateProperty("columns")).toBe("columns");
    expect(stateProperty("title")).toBe("title-state");
    expect(stateProperty("a:b")).toBe("a-b");
    expect(stateProperty("count", "meter@1")).toBe("meter_1-count");
  });

  it("moves state.json and block state into properties once", () => {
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
    const names = new Map(moved.definitions.map((def) => [def.key, def.id]));
    expect(names.has("columns")).toBe(true);
    const [i, m] = moved.notes;
    expect(i.interactive).toEqual({ source: "", meta: {} });
    expect(i.properties).toEqual({
      [names.get("columns")!]: 'json:["a","b"]',
      [names.get("filter")!]: "open",
    });
    expect(m).not.toHaveProperty("blocks");
    expect(m.properties).toEqual({
      tags: ["x"],
      [names.get("meter-count")!]: 4,
    });
    // Nothing left to move.
    expect(migrateSyncedState(moved.notes, moved.definitions)).toBeNull();
  });
});
