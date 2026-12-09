import { describe, expect, it } from "vitest";
import {
  oneNoteQuery,
  activeSpace,
  closeInSpace,
  defaultSpaces,
  keepInSpace,
  loadSpaces,
  moveInSpace,
  neighborSpace,
  newSpace,
  openInSpace,
  pruneSpaces,
  spaceTabIds,
  togglePinInSpace,
  updateSpace,
} from "./spaces";

const blank = () => newSpace("Test");

describe("openInSpace", () => {
  it("opens single clicks as a replaceable preview", () => {
    let space = openInSpace(blank(), "a");
    expect(space).toMatchObject({ preview: "a", active: "a", tabs: [] });
    space = openInSpace(space, "b");
    expect(spaceTabIds(space)).toEqual(["b"]);
  });
  it("keeps tabs and does not duplicate them", () => {
    let space = openInSpace(blank(), "a", true);
    space = openInSpace(space, "b", true);
    space = openInSpace(space, "a");
    expect(space.tabs).toEqual(["a", "b"]);
    expect(space.active).toBe("a");
    expect(space.preview).toBeNull();
  });
  it("shows All notes with null", () => {
    expect(openInSpace(openInSpace(blank(), "a"), null).active).toBeNull();
  });
  it("keeps the preview tab", () => {
    const space = keepInSpace(openInSpace(blank(), "a"), "a");
    expect(space.tabs).toEqual(["a"]);
    expect(space.preview).toBeNull();
  });
});

describe("closeInSpace", () => {
  it("shows the next tab, else the previous, else All notes", () => {
    let space = openInSpace(openInSpace(openInSpace(blank(), "a", true), "b", true), "c", true);
    space = openInSpace(space, "b");
    expect(closeInSpace(space, "b").active).toBe("c");
    expect(closeInSpace(closeInSpace(space, "b"), "c").active).toBe("a");
    expect(closeInSpace(closeInSpace(closeInSpace(space, "b"), "c"), "a").active).toBeNull();
  });
  it("leaves the active tab alone when closing another", () => {
    const space = openInSpace(openInSpace(blank(), "a", true), "b", true);
    expect(closeInSpace(space, "a").active).toBe("b");
  });
});

describe("moveInSpace and pinning", () => {
  it("reorders kept tabs", () => {
    const space = ["a", "b", "c"].reduce((s, id) => openInSpace(s, id, true), blank());
    expect(moveInSpace(space, "a", "c", true).tabs).toEqual(["b", "c", "a"]);
    expect(moveInSpace(space, "c", "a", false).tabs).toEqual(["c", "a", "b"]);
    expect(moveInSpace(space, "a", "a", true)).toBe(space);
  });
  it("pins out of the tabs and unpins the active one back", () => {
    let space = ["a", "b"].reduce((s, id) => openInSpace(s, id, true), blank());
    space = togglePinInSpace(space, "a");
    expect(space.pinned).toEqual(["a"]);
    expect(space.tabs).toEqual(["b"]);
    space = openInSpace(space, "a");
    space = togglePinInSpace(space, "a");
    expect(space.pinned).toEqual([]);
    expect(space.tabs).toEqual(["a", "b"]);
  });
  it("unpins an inactive note back into the tabs", () => {
    let space = ["a", "b"].reduce((s, id) => openInSpace(s, id, true), blank());
    space = togglePinInSpace(space, "a");
    space = openInSpace(space, "b");
    space = togglePinInSpace(space, "a");
    expect(space.pinned).toEqual([]);
    expect(space.tabs).toEqual(["a", "b"]);
  });
});

describe("pruneSpaces", () => {
  it("drops deleted note ids everywhere", () => {
    const base = defaultSpaces();
    const space = openInSpace(openInSpace(activeSpace(base), "a", true), "gone");
    const state = updateSpace({ ...base, essentials: ["gone", "a"] }, space.id, () => space);
    const next = pruneSpaces(state, (id) => id === "a");
    const pruned = activeSpace(next);
    expect(pruned.preview).toBeNull();
    expect(pruned.active).toBeNull();
    expect(pruned.tabs).toEqual(["a"]);
    expect(next.essentials).toEqual(["a"]);
  });
  it("returns the same state when nothing changed", () => {
    const state = defaultSpaces();
    expect(pruneSpaces(state, () => true)).toBe(state);
  });
});

describe("loadSpaces", () => {
  it("falls back to a default space with the migrated queries", () => {
    const queries = [{ expression: "a & b", name: "Both" }];
    for (const raw of [null, "", "not json", "{}", '{"spaces":[]}']) {
      const state = loadSpaces(raw, () => queries);
      expect(state.spaces).toHaveLength(1);
      expect(activeSpace(state).queries).toEqual([...queries, oneNoteQuery]);
    }
  });
  it("turns the old OneNote switch into the onenote saved query", () => {
    const raw = JSON.stringify({
      spaces: [
        { id: "on", showOneNote: true, queries: [{ expression: "a", name: "A" }] },
        { id: "off", showOneNote: false, queries: [] },
        { id: "has", showOneNote: true, queries: [{ expression: "onenote", name: "Mine" }] },
      ],
    });
    const [on, off, has] = loadSpaces(raw).spaces;
    expect(on!.queries).toEqual([{ expression: "a", name: "A" }, oneNoteQuery]);
    expect(off!.queries).toEqual([]);
    expect(has!.queries).toEqual([{ expression: "onenote", name: "Mine" }]);
  });
  it("repairs malformed spaces", () => {
    const raw = JSON.stringify({
      activeId: "missing",
      essentials: ["x", 3, "x"],
      spaces: [
        { id: "s1", name: " ", icon: "Nope", theme: "nope", tabs: ["a", "a", 1], preview: 4, queries: [{ expression: 1 }] },
        { name: "no id" },
      ],
    });
    const state = loadSpaces(raw);
    expect(state.spaces).toHaveLength(1);
    expect(state.activeId).toBe("s1");
    expect(state.essentials).toEqual(["x"]);
    expect(state.spaces[0]).toMatchObject({
      name: "Space",
      icon: "Sparkles",
      theme: "sand",
      tabs: ["a"],
      preview: null,
      queries: [],
    });
  });
  it("migrates date: terms in saved queries to created:", () => {
    const raw = JSON.stringify({
      activeId: "s1",
      essentials: [],
      spaces: [
        {
          id: "s1",
          queries: [
            { expression: "date:2026-12-09", name: "date:2026-12-09" },
            { expression: "#mathe & date:2026-12-10", name: "Mathe" },
          ],
        },
      ],
    });
    expect(activeSpace(loadSpaces(raw)).queries).toEqual([
      { expression: "created:2026-12-09", name: "created:2026-12-09" },
      { expression: "#mathe & created:2026-12-10", name: "Mathe" },
    ]);
  });
  it("round-trips", () => {
    const state = defaultSpaces();
    expect(loadSpaces(JSON.stringify(state))).toEqual(state);
  });
});

describe("neighborSpace", () => {
  it("clamps at the ends", () => {
    const first = newSpace("1");
    const second = newSpace("2");
    const state = { spaces: [first, second], activeId: first.id, essentials: [] };
    expect(neighborSpace(state, -1)).toBeNull();
    expect(neighborSpace(state, 1)?.id).toBe(second.id);
  });
});
