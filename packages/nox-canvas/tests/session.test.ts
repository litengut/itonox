import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prefs = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@nox/core/preferences", async (original) => ({
  ...(await original<object>()),
  readPreference: (key: string) => prefs.get(key),
  writePreference: (key: string, value: unknown) => {
    if (value === undefined) prefs.delete(key);
    else prefs.set(key, value);
  },
}));
vi.mock("../src/previewCache", () => ({ pausePreviews: vi.fn() }));

import { createRoot } from "solid-js";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { Note } from "@nox/core/notes";
import { testNote } from "@nox/core/testing";
import { createCanvasSession, type CanvasSessionHost } from "../src/session";

// Solid's server build runs these: signal writes apply, nothing reacts. The
// session's plain mirrors and the host calls are what is checked.

const element = (id: string, version = 1, versionNonce = 1) =>
  ({ id, version, versionNonce, x: 0, y: 0, width: 10, height: 10, isDeleted: false }) as unknown as ExcalidrawElement;
const canvas = (id: string, elements: ExcalidrawElement[] = []) =>
  testNote(id, { kind: "canvas" }, { elements, files: {} });

function setup(initial: Note[], activeId: string | null = "c") {
  let notes = initial;
  const host: CanvasSessionHost = {
    latestNotes: () => notes,
    activeNoteId: () => activeId,
    appearance: () => "dark",
    ready: () => true,
    update: vi.fn((id: string, change: (note: Note) => Note) => {
      notes = notes.map((item) => (item.id === id ? change(item) : item));
    }),
    commit: vi.fn(),
    keepTab: vi.fn(),
    open: vi.fn(),
    settingsOpen: () => false,
    setMessage: vi.fn(),
    buildNote: vi.fn() as never,
    convertElements: vi.fn(() => []),
  };
  const session = createRoot(() => createCanvasSession(host));
  return { session, host, notes: () => notes };
}

beforeEach(() => {
  vi.useFakeTimers();
  prefs.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("pending canvas edits", () => {
  it("writes an edit into its note once changes pause for 400 ms", () => {
    const { session, host, notes } = setup([canvas("c")]);
    session.onCanvasChange("c", [element("a")], {});
    vi.advanceTimersByTime(399);
    expect(host.update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(host.update).toHaveBeenCalledOnce();
    expect((notes()[0] as unknown as { elements: unknown[] }).elements).toHaveLength(1);
  });

  it("restarts the wait on every change and saves only the latest scene", () => {
    const { session, host, notes } = setup([canvas("c")]);
    session.onCanvasChange("c", [element("a")], {});
    vi.advanceTimersByTime(300);
    session.onCanvasChange("c", [element("a"), element("b")], {});
    vi.advanceTimersByTime(300);
    expect(host.update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(host.update).toHaveBeenCalledOnce();
    expect((notes()[0] as unknown as { elements: unknown[] }).elements).toHaveLength(2);
  });

  it("flushes at once on request and leaves nothing for the timer", () => {
    const { session, host } = setup([canvas("c")]);
    session.onCanvasChange("c", [element("a")], {});
    session.flushCanvasChanges();
    expect(host.update).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1000);
    expect(host.update).toHaveBeenCalledOnce();
    session.flushCanvasChanges();
    expect(host.update).toHaveBeenCalledOnce();
  });

  it("does not touch the note when the scene is unchanged", () => {
    const saved = canvas("c", [element("a", 3, 7)]);
    const { session, host } = setup([saved]);
    // A copy with the same ids, versions and nonces: what Excalidraw reports after a click.
    session.onCanvasChange("c", [element("a", 3, 7)], {});
    session.flushCanvasChanges();
    const [id, change] = (host.update as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(id).toBe("c");
    expect(change(saved)).toBe(saved);
  });

  it("changes the note when an element's version moves on", () => {
    const saved = canvas("c", [element("a", 3, 7)]);
    const { session, host } = setup([saved]);
    session.onCanvasChange("c", [element("a", 4, 8)], {});
    session.flushCanvasChanges();
    const change = (host.update as ReturnType<typeof vi.fn>).mock.calls[0]![1];
    expect(change(saved)).not.toBe(saved);
  });

  it("ignores changes for a note that is not open", () => {
    const { session, host } = setup([canvas("c"), canvas("d")]);
    session.onCanvasChange("d", [element("a")], {});
    vi.advanceTimersByTime(1000);
    expect(host.update).not.toHaveBeenCalled();
  });

  it("flushes pending edits before reading the active scene", () => {
    const { session, host } = setup([canvas("c")]);
    session.onCanvasChange("c", [element("a")], {});
    const scene = session.getActiveScene();
    expect(host.update).toHaveBeenCalledOnce();
    expect(scene.elements).toHaveLength(1);
    expect(scene.background).toBe("#ffffff");
  });
});

describe("canvas theme", () => {
  it("follows the app and flips on request, remembering the choice", () => {
    const { session } = setup([]);
    expect(session.canvasAppearance()).toBe("dark");
    session.toggleCanvasTheme();
    expect(prefs.get("canvasThemeFlipped")).toBe(true);
  });
});

describe("waitForCanvas", () => {
  it("rejects a missing note and a note that is not a canvas", async () => {
    const { session } = setup([testNote("m", { kind: "markdown" }, { text: "" })]);
    await expect(session.waitForCanvas("x")).rejects.toThrow("No note has that ID.");
    await expect(session.waitForCanvas("m")).rejects.toThrow("That note is not a canvas.");
  });
});
