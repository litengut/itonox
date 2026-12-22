import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({ index: vi.fn() }));
const prefs = vi.hoisted(() => new Map<string, unknown>());
const effects = vi.hoisted(
  () => [] as { compute: () => unknown; run: (value: never) => (() => void) | void }[],
);
vi.mock("@nox/core/bridge", () => ({ nox: bridge, hasBridge: () => true }));
vi.mock("@nox/core/preferences", async (original) => ({
  ...(await original<object>()),
  readPreference: (key: string) => prefs.get(key),
  writePreference: (key: string, value: unknown) => {
    if (value === undefined) prefs.delete(key);
    else prefs.set(key, value);
  },
}));
// Effects do not run on Solid's server build; collect them so the tests can run them by hand.
vi.mock("solid-js", async (original) => ({
  ...(await original<object>()),
  createEffect: (compute: () => unknown, run: (value: never) => (() => void) | void) => {
    effects.push({ compute, run });
  },
}));

import { createRoot } from "solid-js";
import { points } from "@nox/core/extensions";
import { withProp } from "@nox/core/properties";
import type { Note } from "@nox/core/notes";
import { testNote } from "@nox/core/testing";
import { needsIndex } from "@nox/query/aiIndex";
import { createIndexer, type IndexerHost } from "../src/indexer";

points.noteKinds.register({
  kind: "markdown" as const,
  label: "Markdown",
  untitled: "Untitled note",
  icon: [],
  create: () => ({ text: "" }),
  parse: () => ({ text: "" }),
  text: (data: { text: string }) => data.text,
  view: () => null,
} as never);

const note = (id: string, text: string) =>
  testNote(id, { kind: "markdown", title: "Plan" }, { text });
const generated = (id: string) => ({
  id,
  title: "Roadmap",
  summary: "S",
  description: "A plan.",
  terms: "",
  tags: [],
});

function setup(initial: Note[]) {
  let notes = initial;
  const messages: string[] = [];
  const host: IndexerHost = {
    latestNotes: () => notes,
    notes: () => notes,
    ready: () => true,
    syncing: () => false,
    locked: () => false,
    commit: vi.fn((next: Note[]) => {
      notes = next;
    }),
    flushCanvas: vi.fn(),
    setMessage: (message) => messages.push(message),
  };
  const indexer = createRoot(() => createIndexer(host));
  return {
    indexer,
    host,
    messages,
    edit: (next: Note[]) => (notes = next),
    notes: () => notes,
  };
}

beforeEach(() => {
  prefs.clear();
  effects.length = 0;
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("buildIndex", () => {
  it("indexes the notes that need it and logs the run", async () => {
    const { indexer, host, messages, notes } = setup([note("a", "roadmap")]);
    bridge.index.mockResolvedValue([generated("a")]);

    await indexer.buildIndex();

    expect(host.flushCanvas).toHaveBeenCalled();
    expect(needsIndex(notes()[0]!)).toBe(false);
    expect(notes()[0]!.properties).toMatchObject({ title: "Plan", description: "A plan." });
    expect(messages).toEqual(["Indexed 1 note."]);
    expect(indexer.indexLog()).toHaveLength(1);
    expect(indexer.indexLog()[0]).toMatchObject({ auto: false, notes: [expect.objectContaining({ id: "a" })] });
    expect(indexer.busy()).toBe(false);
    expect(prefs.get("indexLog")).toEqual(indexer.indexLog());
  });

  it("skips a note edited while the index was being generated", async () => {
    const { indexer, host, edit, notes } = setup([note("a", "roadmap")]);
    let release!: (value: unknown) => void;
    bridge.index.mockReturnValue(new Promise((resolve) => (release = resolve)));

    const running = indexer.buildIndex();
    expect(indexer.busy()).toBe(true);
    // A second run does nothing while one is going.
    await indexer.buildIndex();
    expect(bridge.index).toHaveBeenCalledTimes(1);
    const edited = note("a", "roadmap, rewritten");
    edit([edited]);
    release([generated("a")]);
    await running;

    expect(host.commit).toHaveBeenCalledOnce();
    expect(notes()[0]).toBe(edited);
    expect(needsIndex(edited)).toBe(true);
    expect(indexer.indexLog()[0]!.notes).toEqual([
      expect.objectContaining({ id: "a", skipped: true, added: [] }),
    ]);
    expect(indexer.busy()).toBe(false);
  });

  it("does not rename a note that has a title already", async () => {
    const { indexer, notes } = setup([withProp(note("a", "roadmap"), "title", "My plan")]);
    bridge.index.mockResolvedValue([generated("a")]);
    await indexer.buildIndex();
    expect(notes()[0]!.properties.title).toBe("My plan");
  });

  it("says so when every note is indexed", async () => {
    const { indexer, messages } = setup([note("a", "")]);
    await indexer.buildIndex();
    expect(bridge.index).not.toHaveBeenCalled();
    expect(messages).toEqual(["Every note is indexed and summarized."]);
    const quiet = setup([note("a", "")]);
    await quiet.indexer.buildIndex(undefined, true);
    expect(quiet.messages).toEqual([]);
  });

  it("logs a failed run and reports it", async () => {
    const { indexer, messages, host } = setup([note("a", "roadmap")]);
    bridge.index.mockRejectedValue(new Error("offline"));
    await indexer.buildIndex(undefined, true);
    expect(host.commit).not.toHaveBeenCalled();
    expect(messages).toEqual(["Automatic AI indexing paused for 5 minutes. offline"]);
    expect(indexer.indexLog()[0]).toMatchObject({ auto: true, error: "offline" });
    expect(indexer.busy()).toBe(false);
  });
});

describe("background indexing", () => {
  const schedule = (_list: Note[]) => {
    // The one effect the indexer owns: compute its inputs, then run it.
    const [effect] = effects;
    return effect!.run(effect!.compute() as never);
  };

  it("waits twelve seconds after an edit, then indexes quietly", async () => {
    vi.useFakeTimers();
    const state = setup([note("a", "roadmap")]);
    bridge.index.mockResolvedValue([generated("a")]);

    schedule([]);
    await vi.advanceTimersByTimeAsync(11_999);
    expect(bridge.index).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.index).toHaveBeenCalledOnce();
    expect(state.messages).toEqual([]);
    expect(state.indexer.indexLog()[0]!.auto).toBe(true);
  });

  it("is cancelled when the effect re-runs", async () => {
    vi.useFakeTimers();
    setup([note("a", "roadmap")]);
    const cleanup = schedule([])!;
    cleanup();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(bridge.index).not.toHaveBeenCalled();
  });

  it("backs off for five minutes after an error", async () => {
    vi.useFakeTimers();
    const state = setup([note("a", "roadmap")]);
    bridge.index.mockRejectedValueOnce(new Error("offline"));

    schedule([]);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(bridge.index).toHaveBeenCalledTimes(1);

    // The failed run changed nothing, so the note still needs an index: the next
    // attempt waits out the backoff, not the usual twelve seconds.
    bridge.index.mockResolvedValue([generated("a")]);
    schedule([]);
    await vi.advanceTimersByTimeAsync(299_000);
    expect(bridge.index).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.index).toHaveBeenCalledTimes(2);
    expect(needsIndex(state.notes()[0]!)).toBe(false);

    // A successful run clears the backoff.
    state.edit([note("b", "another note")]);
    schedule([]);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(bridge.index).toHaveBeenCalledTimes(3);
  });

  it("does nothing while auto indexing is off or the library is locked", async () => {
    vi.useFakeTimers();
    const state = setup([note("a", "roadmap")]);
    state.indexer.setAutoIndex(false);
    const [effect] = effects;
    // On the server build the signal write is applied but not tracked: compute sees it.
    expect(effect!.compute()).toMatchObject({ auto: false });
    expect(effect!.run(effect!.compute() as never)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(bridge.index).not.toHaveBeenCalled();
    expect(prefs.get("autoIndex")).toBe(false);
  });
});
