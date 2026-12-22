import { describe, expect, it } from "vitest";
import type { Note } from "@nox/core/notes";
import { testNote } from "@nox/core/testing";
import { arrangedIds, manualOrder } from "../src/model";

const defaultCreated = new Date(2026, 11, 9, 12).getTime();

function note(id: string, tags: string[], created = defaultCreated): Note {
  return testNote(
    id,
    { kind: "markdown", title: id, created, modified: Date.now(), properties: { tags } },
    { text: "" },
  );
}

describe("manual order", () => {
  const ordered = (id: string, order?: number) =>
    order === undefined ? note(id, []) : { ...note(id, []), properties: { tags: [], order } };

  it("lists arranged notes by their order, then the rest as they came", () => {
    const items = [ordered("new"), ordered("b", 1), ordered("old"), ordered("a", 0)];
    expect(manualOrder(items, (item) => item).map((item) => item.id)).toEqual(["a", "b", "new", "old"]);
  });

  it("keeps the list as it came when nothing was arranged", () => {
    const items = [ordered("x"), ordered("y")];
    expect(manualOrder(items, (item) => item).map((item) => item.id)).toEqual(["x", "y"]);
  });

  it("moves a note before or after another in its folder", () => {
    expect(arrangedIds(["a", "b", "c"], "c", "a", true)).toEqual(["c", "a", "b"]);
    expect(arrangedIds(["a", "b", "c"], "a", "c", false)).toEqual(["b", "c", "a"]);
    expect(arrangedIds(["a", "b", "c"], "a", "b", true)).toEqual(["a", "b", "c"]);
  });

  it("inserts a note from another folder, or appends it when the target is gone", () => {
    expect(arrangedIds(["a", "b"], "x", "b", true)).toEqual(["a", "x", "b"]);
    expect(arrangedIds(["a", "b"], "x", "gone", true)).toEqual(["a", "b", "x"]);
  });
});
