import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testNote } from "@nox/core/testing";
import type { Note } from "@nox/core/notes";
import { createSaveQueue } from "./saveQueue";

type Changes = { upserts: Note[]; removed: string[] };

/** Which version each test note stands for. */
const versions = new WeakMap<Note, string>();
const note = (id: string, text = id) => {
  const item = testNote(id, { kind: "markdown" });
  versions.set(item, text);
  return item;
};

/** A queue over a map of notes whose writes can be made to fail or wait. */
function setup() {
  const notes = new Map<string, Note>();
  const writes: { upserts: string[]; removed: string[]; texts: string[] }[] = [];
  const statuses: string[] = [];
  const saved: string[][] = [];
  const control = {
    fail: false,
    gate: undefined as Promise<void> | undefined,
    /** A note whose writes always fail. */
    broken: "",
  };
  const queue = createSaveQueue({
    saveChanges: async ({ upserts, removed }: Changes) => {
      await control.gate;
      if (control.fail || upserts.some((item) => item.id === control.broken))
        throw new Error("disk full");
      writes.push({
        upserts: upserts.map((item) => item.id),
        removed,
        texts: upserts.map((item) => versions.get(item) ?? ""),
      });
    },
    latest: (id) => notes.get(id),
    onStatus: (status) => statuses.push(status),
    onSaved: (ids) => saved.push(ids),
    onError: () => {},
  });
  const edit = (item: Note) => {
    notes.set(item.id, item);
    queue.change([item.id]);
  };
  const remove = (id: string) => {
    notes.delete(id);
    queue.change([id]);
  };
  return { queue, notes, writes, statuses, saved, control, edit, remove };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("keeps a failed note and reports Saved locally only once it is written", async () => {
  const t = setup();
  t.control.fail = true;
  t.edit(note("a"));
  expect(await t.queue.settled()).toBe(false);
  expect(t.statuses.at(-1)).toBe("Save failed");
  expect(t.saved).toEqual([]);

  t.control.fail = false;
  t.edit(note("b"));
  expect(await t.queue.settled()).toBe(true);
  expect(t.writes).toEqual([{ upserts: ["a", "b"], removed: [], texts: ["a", "b"] }]);
  expect(t.statuses.at(-1)).toBe("Saved locally");
  expect(t.saved).toEqual([["a", "b"]]);
  t.queue.dispose();
});

it("writes the latest version of a failed note on retry", async () => {
  const t = setup();
  t.control.fail = true;
  t.edit(note("a", "one"));
  await t.queue.settled();
  t.notes.set("a", note("a", "two"));
  t.control.fail = false;
  await t.queue.flush();
  expect(t.writes).toEqual([{ upserts: ["a"], removed: [], texts: ["two"] }]);
});

it("turns a failed note that was removed into a removal and a removed one that came back into an upsert", async () => {
  const t = setup();
  t.control.fail = true;
  t.edit(note("a"));
  t.edit(note("b"));
  await t.queue.settled();
  t.remove("a");
  t.notes.delete("b");
  t.queue.change(["b"]);
  t.notes.set("b", note("b", "back"));
  t.queue.change(["b"]);
  t.control.fail = false;
  await t.queue.flush();
  expect(t.writes).toEqual([{ upserts: ["b"], removed: ["a"], texts: ["back"] }]);
});

it("keeps a change made while a save is in flight", async () => {
  const t = setup();
  let release!: () => void;
  t.control.gate = new Promise<void>((resolve) => (release = resolve));
  t.edit(note("a", "one"));
  t.notes.set("a", note("a", "two"));
  t.queue.change(["a"]);
  release();
  expect(await t.queue.settled()).toBe(true);
  expect(t.writes.at(-1)?.texts).toEqual(["two"]);
  expect(t.statuses.filter((status) => status === "Saved locally")).toHaveLength(1);
  expect(t.statuses.at(-1)).toBe("Saved locally");
});

it("throws from flush while a save keeps failing", async () => {
  const t = setup();
  t.control.fail = true;
  t.edit(note("a"));
  await expect(t.queue.flush()).rejects.toThrow("disk full");
  expect(await t.queue.settled()).toBe(false);
  t.queue.dispose();
});

it("flush resolves when there is nothing to save", async () => {
  const t = setup();
  await expect(t.queue.flush()).resolves.toBeUndefined();
});

it("retries with a growing delay", async () => {
  const t = setup();
  t.control.fail = true;
  t.edit(note("a"));
  await vi.advanceTimersByTimeAsync(0);
  const failures = () => t.statuses.filter((status) => status === "Save failed").length;
  expect(failures()).toBe(1);
  await vi.advanceTimersByTimeAsync(1999);
  expect(failures()).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(failures()).toBe(2);
  await vi.advanceTimersByTimeAsync(4999);
  expect(failures()).toBe(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(failures()).toBe(3);
  await vi.advanceTimersByTimeAsync(15000);
  expect(failures()).toBe(4);
  await vi.advanceTimersByTimeAsync(30000);
  expect(failures()).toBe(5);
  await vi.advanceTimersByTimeAsync(30000);
  expect(failures()).toBe(6);

  t.control.fail = false;
  await vi.advanceTimersByTimeAsync(30000);
  expect(t.writes).toEqual([{ upserts: ["a"], removed: [], texts: ["a"] }]);
  expect(await t.queue.settled()).toBe(true);
});

it("clears the retry timer on dispose and on reset", async () => {
  const idle = vi.getTimerCount();
  const t = setup();
  t.control.fail = true;
  t.edit(note("a"));
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(idle + 1);
  t.queue.dispose();
  expect(vi.getTimerCount()).toBe(idle);

  const u = setup();
  u.control.fail = true;
  u.edit(note("a"));
  await vi.advanceTimersByTimeAsync(0);
  u.queue.reset();
  expect(vi.getTimerCount()).toBe(idle);
  expect(await u.queue.settled()).toBe(true);
});

it("writes the other notes when one of them keeps failing", async () => {
  const t = setup();
  t.control.broken = "a";
  t.edit(note("a"));
  t.edit(note("b"));
  expect(await t.queue.settled()).toBe(false);
  expect(t.saved.flat()).toEqual(["b"]);
  expect(t.statuses.at(-1)).toBe("Save failed");
  t.queue.dispose();
});

it("keeps a removed note on disk until the notes changed with it are written", async () => {
  const t = setup();
  t.control.broken = "original";
  // Keeping a conflict copy: the original takes its content and the copy goes.
  t.notes.set("original", note("original"));
  t.queue.change(["copy", "original", "other"]);
  t.notes.set("other", note("other"));
  expect(await t.queue.settled()).toBe(false);
  expect(t.writes.flatMap((write) => write.upserts)).toEqual(["other"]);
  expect(t.writes.flatMap((write) => write.removed)).toEqual([]);

  t.control.broken = "";
  await t.queue.flush();
  expect(t.writes.at(-1)).toMatchObject({ upserts: ["original"], removed: ["copy"] });
});

it("sends the last edit at once when the window closes during a write", async () => {
  const t = setup();
  let open = () => {};
  t.control.gate = new Promise((resolve) => (open = resolve));
  t.edit(note("a", "old"));
  await vi.advanceTimersByTimeAsync(0);
  t.edit(note("a", "new"));
  t.control.gate = undefined;
  t.queue.sendNow();
  await vi.advanceTimersByTimeAsync(0);
  expect(t.writes.map((write) => write.texts)).toEqual([["new"]]);
  open();
  t.queue.dispose();
});
