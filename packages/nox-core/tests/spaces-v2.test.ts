import { describe, expect, it } from "vitest";
import {
  activeSpace, closeInSpace, keepInSpace, moveInSpace, moveTabBetweenSpaces, neighborSpace,
  noteIdFromTab, noteTab, openInSpace, pageTab, parseTabKey, pruneSpaces, setSpaceData,
  tabKey, togglePinInSpace, toggleEssential, pushHistory, back, forward,
  spacesFromLegacy, spacesToLegacy,
} from "../src/spaces/index";
import type { Space, SpacesState } from "../src/spaces/index";

const space = (id = "s", extra: Partial<Space> = {}): Space => ({
  id, name: id, icon: "Sparkles", look: { theme: "night" },
  tabs: [], preview: null, pinned: [], active: null, ...extra,
});
const state = (...spaces: Space[]): SpacesState => ({
  version: 2, spaces, activeId: spaces[0]!.id, essentials: [],
});

declare module "../src/spaces/types" {
  interface SpaceData {
    test: { x: number };
  }
}

describe("tab keys", () => {
  it("round trips", () => {
    expect(tabKey({ type: "note", id: "a" })).toBe("note:a");
    expect(pageTab("claude")).toBe("page:claude");
    expect(parseTabKey("note:a:b")).toEqual({ type: "note", id: "a:b" });
    expect(parseTabKey("page:claude")).toEqual({ type: "page", id: "claude" });
    expect(parseTabKey("nope")).toBeUndefined();
    expect(parseTabKey("x:y")).toBeUndefined();
  });
});

describe("transitions", () => {
  it("previews, keeps, closes", () => {
    let s = openInSpace(space(), noteTab("a"));
    expect(s).toMatchObject({ preview: "note:a", active: "note:a" });
    s = openInSpace(s, noteTab("b"));
    expect(s.preview).toBe("note:b");
    s = keepInSpace(s, noteTab("b"));
    expect(s.tabs).toEqual(["note:b"]);
    s = openInSpace(s, noteTab("c"), true);
    s = closeInSpace(s, noteTab("c"));
    expect(s.active).toBe("note:b");
    expect(openInSpace(s, null).active).toBeNull();
  });
  it("pins and moves", () => {
    let s = space("s", { tabs: ["note:a", "note:b", "note:c"] });
    s = moveInSpace(s, "note:a", "note:c", true);
    expect(s.tabs).toEqual(["note:b", "note:c", "note:a"]);
    s = togglePinInSpace(s, "note:c");
    expect(s).toMatchObject({ pinned: ["note:c"], tabs: ["note:b", "note:a"] });
    s = togglePinInSpace(s, "note:c");
    expect(s.tabs[0]).toBe("note:c");
  });
  it("decodes note keys for editor pools and preserves destination pins", () => {
    expect(noteIdFromTab(noteTab("x:y"))).toBe("x:y");
    expect(noteIdFromTab(pageTab("x"))).toBeUndefined();
    expect(noteIdFromTab(null)).toBeUndefined();
    const before = state(space("a", { tabs: ["note:x"] }), space("b", { pinned: ["note:x"] }));
    const moved = moveTabBetweenSpaces(before, "note:x", "a", "b");
    expect(moved.spaces[0]?.tabs).toEqual([]);
    expect(moved.spaces[1]).toMatchObject({ tabs: [], pinned: ["note:x"], active: "note:x" });
  });

  it("moves between spaces, essentials, prune, neighbor, data", () => {
    let st = state(space("a", { tabs: ["note:x"], active: "note:x" }), space("b"));
    st = moveTabBetweenSpaces(st, "note:x", "a", "b");
    expect(st.spaces[0]!.tabs).toEqual([]);
    expect(st.spaces[1]).toMatchObject({ tabs: ["note:x"], active: "note:x" });
    st = toggleEssential(st, "note:x");
    expect(st.essentials).toEqual(["note:x"]);
    expect(st.spaces[1]!.tabs).toEqual([]);
    st = toggleEssential(st, "note:x");
    expect(st.spaces[0]!.tabs).toEqual(["note:x"]);
    const pruned = pruneSpaces(st, (ref) => ref.type === "page");
    expect(pruned.spaces[0]!.tabs).toEqual([]);
    expect(pruneSpaces(st, () => true)).toBe(st);
    expect(activeSpace(st).id).toBe("a");
    expect(activeSpace({ ...st, activeId: "missing" }).id).toBe("a");
    expect(neighborSpace(st, 1)?.id).toBe("b");
    expect(neighborSpace(st, -1)).toBeNull();
    const withData = setSpaceData(st, "a", "test", () => ({ x: 1 }));
    expect(withData.spaces[0]!.data?.test).toEqual({ x: 1 });
    expect(setSpaceData(withData, "a", "test", () => undefined).spaces[0]!.data).toBeUndefined();
  });
});

describe("history", () => {
  it("pushes, goes back and forward, caps", () => {
    let h = pushHistory(undefined, null, "note:a", 3);
    h = pushHistory(h, "note:a", "note:b", 3);
    expect(h.stack).toEqual([null, "note:a", "note:b"]);
    const b = back(h);
    expect(b.target).toBe("note:a");
    expect(forward(b.history).target).toBe("note:b");
    expect(forward(h).target).toBeUndefined();
    h = pushHistory(b.history, "note:a", "note:c", 3);
    expect(h.stack).toEqual([null, "note:a", "note:c"]);
    h = pushHistory(h, "note:c", "note:d", 3);
    expect(h.stack).toHaveLength(3);
  });
});

describe("legacy", () => {
  const raw = {
    spaces: [{
      id: "s1", name: "Notes", icon: "Home", theme: "sand", appearance: "dark",
      customTheme: { h: 10, c: 0.05 },
      tabs: ["n1", "itonox:claude"], preview: "n2", pinned: ["itonox:ai-activity"],
      queries: [{ name: "Todo", expression: "tag:todo", tree: true }],
      active: "n1",
    }],
    activeId: "s1", essentials: ["n3"],
  };
  it("round trips", () => {
    const st = spacesFromLegacy(raw);
    expect(st.version).toBe(2);
    expect(st.spaces[0]).toMatchObject({
      tabs: ["note:n1", "page:claude"], preview: "note:n2",
      pinned: ["page:ai-activity"], active: "note:n1",
      look: { theme: "sand", appearance: "dark", custom: { h: 10, c: 0.05 } },
    });
    expect(st.spaces[0]!.data).toMatchObject({ query: { folders: [{ name: "Todo", expression: "tag:todo" }] } });
    expect(st.essentials).toEqual(["note:n3"]);
    const legacy = spacesToLegacy(st);
    expect(legacy).toMatchObject({
      spaces: [
        {
          tabs: raw.spaces[0]!.tabs, preview: "n2", pinned: ["itonox:ai-activity"],
          theme: "sand", appearance: "dark", customTheme: { h: 10, c: 0.05 }, active: "n1",
          queries: [{ name: "Todo", tree: true }],
        },
      ],
      essentials: ["n3"],
    });
  });
  it("returns null from neighborSpace when spaces is empty", () => {
    expect(neighborSpace({ version: 2, spaces: [], activeId: "", essentials: [] }, 1)).toBeNull();
  });
});
