import { beforeEach, describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({ saveSpaces: vi.fn(() => Promise.resolve()) }));
vi.mock("@nox/core/bridge", () => ({ nox: bridge, hasBridge: () => true }));

import { createRoot } from "solid-js";
import { noteTab } from "@nox/core/spaces";
import { testNote } from "@nox/core/testing";
import { createSpacesState, type SpacesHost } from "../src/spacesState";

function setup(live = new Set(["a", "b", "c"])) {
  const host: SpacesHost = {
    flushCanvas: vi.fn(),
    setSettingsOpen: vi.fn(),
    onActiveChanged: vi.fn(),
    hasNote: (id) => live.has(id),
    expectFocus: vi.fn(),
    focusLive: vi.fn(),
    ask: vi.fn(),
  };
  const spaces = createRoot(() => createSpacesState(host));
  return { spaces, host, live };
}

/** The shown tab and the kept tabs of the shown space. */
const shown = (spaces: ReturnType<typeof setup>["spaces"]) => {
  const space = spaces.latestActiveSpace();
  return { active: space.active, tabs: space.tabs };
};

beforeEach(() => vi.clearAllMocks());

describe("tabs", () => {
  it("opens notes as kept tabs and tells the host the shown tab changed", () => {
    const { spaces, host } = setup();
    spaces.open("a", undefined, true);
    spaces.open("b", undefined, true);

    expect(shown(spaces)).toEqual({ active: noteTab("b"), tabs: [noteTab("a"), noteTab("b")] });
    expect(host.onActiveChanged).toHaveBeenLastCalledWith(noteTab("b"));
    expect(host.setSettingsOpen).toHaveBeenCalledWith(false);
    expect(host.flushCanvas).toHaveBeenCalled();
    expect(spaces.activeNoteId()).toBe("b");
  });

  it("shows the next tab when the active one closes", () => {
    const { spaces } = setup();
    for (const id of ["a", "b", "c"]) spaces.open(id, undefined, true);
    spaces.open("b");
    spaces.closeTab(noteTab("b"));

    expect(shown(spaces)).toEqual({ active: noteTab("c"), tabs: [noteTab("a"), noteTab("c")] });
  });

  it("falls back to the tab before when the last one closes", () => {
    const { spaces } = setup();
    spaces.open("a", undefined, true);
    spaces.open("b", undefined, true);
    spaces.closeTab(noteTab("b"));

    expect(shown(spaces).active).toBe(noteTab("a"));
  });

  it("reopens the last closed tab that is still in the library", () => {
    const { spaces, live } = setup();
    for (const id of ["a", "b", "c"]) spaces.open(id, undefined, true);
    spaces.closeTab(noteTab("c"));
    spaces.closeTab(noteTab("b"));
    live.delete("b");

    spaces.reopenTab();
    expect(shown(spaces)).toEqual({ active: noteTab("c"), tabs: [noteTab("a"), noteTab("c")] });
  });

  it("does not reopen a tab that is open already", () => {
    const { spaces } = setup();
    spaces.open("a", undefined, true);
    spaces.closeTab(noteTab("a"));
    spaces.open("a", undefined, true);
    const before = spaces.latest();
    spaces.reopenTab();
    expect(spaces.latest()).toBe(before);
  });

  it("stops showing a note that is gone", () => {
    const { spaces } = setup();
    spaces.open("a", undefined, true);
    spaces.open("b", undefined, true);
    spaces.pruneMissingNotes([testNote("a", { kind: "markdown" })]);

    // The shown tab was a missing note: nothing is shown now.
    expect(shown(spaces)).toEqual({ active: null, tabs: [noteTab("a")] });
  });
});

describe("history", () => {
  it("goes back and forward through the shown tabs without recording the walk", () => {
    const { spaces } = setup();
    spaces.open("a", undefined, true);
    spaces.open("b", undefined, true);
    spaces.open("c", undefined, true);

    spaces.goBack();
    expect(shown(spaces).active).toBe(noteTab("b"));
    spaces.goBack();
    expect(shown(spaces).active).toBe(noteTab("a"));
    spaces.goForward();
    expect(shown(spaces).active).toBe(noteTab("b"));
    spaces.goForward();
    expect(shown(spaces).active).toBe(noteTab("c"));
    spaces.goForward();
    expect(shown(spaces).active).toBe(noteTab("c"));
  });

  it("skips a tab whose note is gone", () => {
    const { spaces, live } = setup();
    spaces.open("a", undefined, true);
    spaces.open("b", undefined, true);
    spaces.open("c", undefined, true);
    live.delete("b");

    spaces.goBack();
    expect(shown(spaces).active).toBe(noteTab("a"));
  });

  it("keeps a history per space and forgets a deleted space's", () => {
    const { spaces } = setup();
    spaces.open("a", undefined, true);
    spaces.open("b", undefined, true);
    spaces.addSpace({ name: "Other" });
    expect(spaces.latestActiveSpace().name).toBe("Other");
    // The new space has nothing to go back to.
    spaces.goBack();
    expect(shown(spaces).active).toBeNull();
    const first = spaces.latest().spaces[0]!.id;
    spaces.switchSpace(first);
    spaces.goBack();
    expect(shown(spaces).active).toBe(noteTab("a"));
  });
});

describe("spaces", () => {
  it("adds, switches and deletes spaces after confirming", () => {
    const { spaces, host } = setup();
    const first = spaces.latest().activeId;
    spaces.addSpace({ name: "  Work  " });
    expect(spaces.latest().spaces.map((space) => space.name)).toEqual(["Notes", "Work"]);

    spaces.switchSpace(first);
    expect(spaces.latest().activeId).toBe(first);

    const work = spaces.latest().spaces[1]!.id;
    spaces.deleteSpace(work);
    expect(spaces.latest().spaces).toHaveLength(2);
    const form = vi.mocked(host.ask).mock.calls[0]![0];
    expect(form).toMatchObject({ title: "Delete space", destructive: true });
    form.confirm("");
    expect(spaces.latest().spaces.map((space) => space.id)).toEqual([first]);
  });

  it("keeps the last space", () => {
    const { spaces, host } = setup();
    spaces.deleteSpace(spaces.latest().activeId);
    expect(host.ask).not.toHaveBeenCalled();
  });

  it("saves only after the library has loaded", async () => {
    const { spaces } = setup();
    spaces.addSpace({ name: "Early" });
    spaces.flushPending();
    await spaces.latestSave();
    expect(bridge.saveSpaces).not.toHaveBeenCalled();

    spaces.markLoaded();
    spaces.addSpace({ name: "Late" });
    spaces.flushPending();
    await spaces.latestSave();
    expect(bridge.saveSpaces).toHaveBeenCalledOnce();
    expect(bridge.saveSpaces).toHaveBeenCalledWith(spaces.latest());
  });
});
