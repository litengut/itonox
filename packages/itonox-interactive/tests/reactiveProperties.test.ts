import { expect, test, vi } from "vitest";
import { createEffect, createRoot, createSignal, flush } from "solid-js";
import { newNote, type Note } from "@itonox/notes";
import { builtIns, publishDefinitions } from "@itonox/tags/properties/model";
import { createNotePropertySource } from "../src/properties";
import { createPropertySignals } from "../src/renderer/propertySignals";

// Exercise Solid's client scheduler instead of Vitest's default SSR signals.
vi.mock("solid-js", async () => ({
  ...(await vi.importActual<typeof import("solid-js")>("solid-js")),
  ...(await import("@solidjs/signals")),
}));

test("one property write updates only its Solid readers across frames", () => {
  publishDefinitions([
    ...builtIns,
    { id: "p1", key: "rating", name: "Rating", type: "number" },
    { id: "p2", key: "status", name: "Status", type: "text" },
  ]);
  const [note, setNote] = createSignal<Note>({
    ...newNote("markdown", "Book"),
    properties: { p1: 1, p2: "Draft" },
  });
  const source = createNotePropertySource(note, (edit) => setNote(edit));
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
    setNote((n) => ({ ...n, markdown: "Body edit" }));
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
    publishDefinitions(builtIns);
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
