import { afterEach, describe, expect, it } from "vitest";
import { builtIns, publishDefinitions } from "@itonox/tags/properties/model";
import { createPropertySignals } from "../src/renderer/propertySignals";

afterEach(() => publishDefinitions(builtIns));

function setup() {
  const sent: [string, unknown][] = [];
  const signals = createPropertySignals((key, value) =>
    sent.push([key, value]),
  );
  signals.receive({ title: "Book", rating: 2, status: "To do" });
  return { signals, sent };
}

describe("property signals", () => {
  // Tests run Solid's server build, where effects don't re-run: these check
  // values. Fine-grained updates are one signal per key (see the module).
  it("reads each property, and updates only from new values", () => {
    const { signals } = setup();
    expect(signals.proxy.rating).toBe(2);
    expect(signals.proxy.status).toBe("To do");
    expect(signals.proxy.missing).toBeUndefined();
    signals.receive({ title: "Book", rating: 2, status: "Done" });
    expect(signals.proxy.status).toBe("Done");
    expect("status" in signals.proxy).toBe(true);
    expect(Object.keys(signals.proxy)).toEqual(["title", "rating", "status"]);
  });

  it("writes at once, sends the write, and takes the app's answer", () => {
    const { signals, sent } = setup();
    signals.write("rating", 4);
    expect(signals.proxy.rating).toBe(4);
    expect(sent).toEqual([["rating", 4]]);
    // The app rejected it and sent the saved values back.
    signals.receive({ title: "Book", rating: 2, status: "To do" });
    expect(signals.proxy.rating).toBe(2);
    signals.write("rating", null);
    expect(signals.proxy.rating).toBeUndefined();
    expect(sent.at(-1)).toEqual(["rating", null]);
  });

  it("resolves display names and offers a signal pair", () => {
    publishDefinitions([
      ...builtIns,
      { id: "p1", key: "due-date", name: "Due date", type: "date" },
    ]);
    const { signals, sent } = setup();
    const [due, setDue] = signals.use<string>("Due date");
    setDue("2026-12-31");
    expect(sent).toEqual([["due-date", "2026-12-31"]]);
    expect(due()).toBe("2026-12-31");
    const [rating, setRating] = signals.use<number>("rating");
    setRating((previous) => (previous ?? 0) + 1);
    expect(rating()).toBe(3);
    expect(() => {
      (signals.proxy as Record<string, unknown>).rating = 1;
    }).toThrow(/read-only/);
  });
});
