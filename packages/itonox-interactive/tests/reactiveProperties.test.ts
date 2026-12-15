import { createTestCatalog } from "@itonox/property-types/testing";
import { expect, onTestFinished, test, vi } from "vitest";
import { createEffect, createRoot, createSignal, flush } from "solid-js";
import type { Note } from "@itonox/core/notes";
import { testNote } from "@itonox/core/testing";
import { createNotePropertySource } from "../src/properties";
import { createPropertySignals } from "../src/renderer/propertySignals";

// Exercise Solid's client scheduler instead of Vitest's default SSR signals.
vi.mock("solid-js", async () => ({
  ...(await vi.importActual<typeof import("solid-js")>("solid-js")),
  ...(await import("@solidjs/signals")),
}));

test("one property write updates only its Solid readers across frames", () => {
  const { catalog, dispose: disposeCatalog } = createTestCatalog({
    saved: [
      { id: "p1", key: "rating", name: "Rating", type: { id: "number" }, access: "editable", owner: "user" },
      { id: "p2", key: "status", name: "Status", type: { id: "text" }, access: "editable", owner: "user" },
    ],
  });
  onTestFinished(disposeCatalog);
  const [note, setNote] = createSignal<Note>(
    testNote(
      "book",
      { kind: "markdown", title: "Book", properties: { p1: 1, p2: "Draft" } },
      { text: "" },
    ),
  );
  const source = createNotePropertySource(catalog, note, (edit) => setNote(edit));
  const frame = createPropertySignals(source.set);
  frame.receive(source.values());
  const delivery = vi.fn(frame.receive);
  const unsubscribe = source.subscribe(delivery);
  const ratings: unknown[] = [];
  const statuses: unknown[] = [];
  const local: unknown[] = [];
  const dispose = createRoot((dispose) => {
    createEffect(
      () => frame.proxy.rating,
      (value) => {
        ratings.push(value);
      },
    );
    createEffect(
      () => frame.proxy.status,
      (value) => {
        statuses.push(value);
      },
    );
    createEffect(
      () => source.get("p1"),
      (value) => {
        local.push(value);
      },
    );
    return dispose;
  });
  try {
    flush();
    source.set("rating", 2);
    flush();
    expect(delivery).toHaveBeenCalledWith({ rating: 2 }, true);
    expect(ratings).toEqual([1, 2]);
    expect(local).toEqual([1, 2]);
    expect(statuses).toEqual(["Draft"]);
    setNote((n) => ({ ...n, text: "Body edit" }));
    flush();
    expect(delivery).toHaveBeenCalledTimes(1);
    source.set("rating", null);
    flush();
    expect(ratings).toEqual([1, 2, undefined]);
    expect(frame.proxy.status).toBe("Draft");
    expect(Object.keys(frame.proxy)).toContain("rating");
  } finally {
    dispose();
    unsubscribe();
    source.dispose();
    flush();
  }
});

test("functional property setters compose within a native Solid batch", () => {
  const send = vi.fn();
  const frame = createPropertySignals(send);
  frame.receive({ rating: 1 });
  const [rating, setRating] = frame.use<number>("rating");
  const values: unknown[] = [];
  const dispose = createRoot((dispose) => {
    createEffect(rating, (value) => {
      values.push(value);
    });
    return dispose;
  });
  try {
    flush();
    setRating((n) => (n ?? 0) + 1);
    setRating((n) => (n ?? 0) + 1);
    flush();
    expect(values).toEqual([1, 3]);
    expect(send).toHaveBeenLastCalledWith("rating", 3, 2);
    frame.receive({ rating: 2, status: "Draft" }, false, 1);
    flush();
    expect(rating()).toBe(3);
    expect(frame.proxy.status).toBe("Draft");
    frame.receive({ rating: 2 }, true, 1);
    flush();
    expect(rating()).toBe(3);
    frame.receive({ rating: 3 }, true, 2);
    flush();
    expect(values).toEqual([1, 3]);
  } finally {
    dispose();
  }
});

test("soft hover stays inside the node and cancel reveals the newest shared value", () => {
  const send = vi.fn();
  const frame = createPropertySignals(send);
  const peer = createPropertySignals(vi.fn());
  frame.receive({ rating: 1 });
  peer.receive({ rating: 1 });
  const [rating, setRating] = frame.use<number>("rating");
  for (const n of [2, 3, 4, 5]) {
    setRating.soft(n);
    flush();
    expect(rating()).toBe(n);
    expect(frame.proxy.rating).toBe(n);
    expect(peer.proxy.rating).toBe(1);
  }
  frame.receive({ rating: 2 }, true);
  flush();
  expect(rating()).toBe(5);
  frame.write.cancel("rating");
  flush();
  expect(rating()).toBe(2);
  setRating.commit();
  expect(send).not.toHaveBeenCalled();
});

test("commit publishes only the final batched preview and preserves the original label", () => {
  const send = vi.fn();
  const frame = createPropertySignals(send);
  const [goal, setGoal] = frame.use<number>("Reading Goal");
  frame.write.soft("Reading Goal", 2);
  setGoal.soft((n) => (n ?? 0) + 1);
  setGoal.soft((n) => (n ?? 0) + 1);
  expect(send).not.toHaveBeenCalled();
  frame.write.commit("reading-goal");
  setGoal.commit();
  setGoal.cancel();
  flush();
  expect(goal()).toBe(4);
  expect(send.mock.calls).toEqual([["Reading Goal", 4, 1]]);
});

test("soft clear, hard replacement, rejection and reload keep their scopes", () => {
  const send = vi.fn();
  const frame = createPropertySignals(send);
  frame.receive({ rating: 1 });
  const [rating, setRating] = frame.use<number>("rating");
  setRating.soft(null);
  flush();
  expect(rating()).toBeUndefined();
  setRating.commit();
  expect(send).toHaveBeenLastCalledWith("rating", null, 1);
  setRating.soft(4);
  frame.write("rating", 5);
  setRating.cancel();
  flush();
  expect(rating()).toBe(5);
  setRating.soft(2);
  frame.receive({ rating: 1 }, false, 2);
  flush();
  expect(rating()).toBe(2);
  setRating.cancel();
  flush();
  expect(rating()).toBe(1);
  setRating.soft(4);
  frame.reset({ rating: 3 });
  setRating.commit();
  flush();
  expect(rating()).toBe(3);
  expect(send).toHaveBeenCalledTimes(2);
});

test("hover previews do not change the click target or notify shared readers", () => {
  const send = vi.fn();
  const frame = createPropertySignals(send);
  frame.receive({ rating: 2 });
  const [rating, setRating] = frame.use<number>("rating");
  const shared: unknown[] = [];
  const visible: unknown[] = [];
  const active: boolean[] = [];
  const dispose = createRoot((dispose) => {
    createEffect(rating.shared, (n) => {
      shared.push(n);
    });
    createEffect(rating, (n) => {
      visible.push(n);
    });
    createEffect(rating.previewing, (yes) => {
      active.push(yes);
    });
    return dispose;
  });
  const click = (n: number) => setRating(rating.shared() === n ? null : n);
  try {
    flush();
    for (const n of [3, 4, 5]) {
      setRating.preview(n);
      flush();
    }
    expect(visible).toEqual([2, 3, 4, 5]);
    expect(shared).toEqual([2]);
    expect(active).toEqual([false, true]);
    expect(send).not.toHaveBeenCalled();
    click(5);
    setRating.cancel();
    flush();
    expect(shared).toEqual([2, 5]);
    expect(visible).toEqual([2, 3, 4, 5]);
    expect(active).toEqual([false, true, false]);
    click(5);
    flush();
    expect(send.mock.calls).toEqual([
      ["rating", 5, 1],
      ["rating", null, 2],
    ]);
    expect(rating()).toBeUndefined();
  } finally {
    dispose();
  }
});

test("shared edits are observable under a preview, including a preview of clear", () => {
  const send = vi.fn();
  const frame = createPropertySignals(send);
  frame.receive({ rating: 1 });
  const [rating, setRating] = frame.use<number>("rating");
  frame.write.preview("rating", null);
  flush();
  expect(rating.previewing()).toBe(true);
  expect(rating()).toBeUndefined();
  expect(rating.shared()).toBe(1);
  frame.receive({ rating: 3 }, true);
  flush();
  expect(rating.shared()).toBe(3);
  expect(rating()).toBeUndefined();
  setRating.cancel();
  flush();
  expect(rating()).toBe(3);
  expect(rating.previewing()).toBe(false);
  expect(send).not.toHaveBeenCalled();
  setRating.preview(4);
  setRating.commit();
  flush();
  expect(rating.shared()).toBe(4);
  expect(rating.previewing()).toBe(false);
  expect(send.mock.calls).toEqual([["rating", 4, 1]]);
});
