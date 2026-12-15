import { describe, expect, it } from "vitest";
import { migrateSpacesFile, spacesToFile } from "./spacesFile";

const legacy = {
  spaces: [
    {
      id: "s1",
      name: "Work",
      icon: "Briefcase",
      theme: "ocean",
      appearance: "dark",
      customTheme: { h: 200, c: 0.1, grain: 0.5 },
      tabs: ["n1", "itonox:claude", "n1", "n2"],
      preview: "n3",
      pinned: ["n2", "itonox:ai-activity"],
      queries: [
        { expression: "tag:work", name: "Work", tree: true, groupBy: "status" },
        { expression: "tag:home", name: "Home" },
        { bogus: true },
      ],
      active: "itonox:claude",
    },
    { id: "s1", name: "dup", tabs: [] },
    { name: "no id" },
    { id: "s2", name: "  ", icon: 7, theme: 3, tabs: "x" },
  ],
  activeId: "missing",
  essentials: ["n9", "itonox:claude", "n9"],
};

describe("migrateSpacesFile: legacy", () => {
  it("maps today's spaces.json to v2", () => {
    const { state, migrated } = migrateSpacesFile(legacy);
    expect(migrated).toBe(true);
    expect(state.version).toBe(2);
    expect(state.activeId).toBe("s1");
    expect(state.essentials).toEqual(["note:n9", "page:claude"]);
    expect(state.spaces).toHaveLength(2);
    expect(state.spaces[0]).toEqual({
      id: "s1",
      name: "Work",
      icon: "Briefcase",
      look: { theme: "ocean", appearance: "dark", custom: { h: 200, c: 0.1, grain: 0.5 } },
      tabs: ["note:n1", "page:claude", "note:n2"],
      preview: "note:n3",
      pinned: ["note:n2", "page:ai-activity"],
      active: "page:claude",
      data: {
        query: {
          folders: [
            { id: "q1", expression: "tag:work", name: "Work", layout: { as: "groups", by: "status" } },
            { id: "q2", expression: "tag:home", name: "Home", layout: { as: "list" } },
          ],
        },
      },
    });
    expect(state.spaces[1]).toEqual({
      id: "s2",
      name: "Space",
      icon: "Sparkles",
      look: { theme: "night" },
      tabs: [],
      preview: null,
      pinned: [],
      active: null,
    });
  });

  it("falls back to one default space", () => {
    const { state } = migrateSpacesFile({ spaces: [] });
    expect(state.spaces).toHaveLength(1);
    expect(state.activeId).toBe(state.spaces[0]!.id);
  });

  it("rejects what is not an object or has a newer version", () => {
    expect(() => migrateSpacesFile(null)).toThrow(/not an object/);
    expect(() => migrateSpacesFile({ version: 9 })).toThrow(/unsupported version 9/);
  });
});

describe("version 2", () => {
  it("round trips", () => {
    const { state } = migrateSpacesFile(legacy);
    const file = JSON.parse(JSON.stringify(spacesToFile(state)));
    const again = migrateSpacesFile(file);
    expect(again.migrated).toBe(false);
    expect(again.state).toEqual(state);
  });

  it("repairs a stale activeId and duplicate tabs", () => {
    const { state } = migrateSpacesFile({
      version: 2,
      activeId: "gone",
      essentials: ["note:a", "note:a"],
      spaces: [
        { id: "a", name: "A", icon: "Sparkles", look: { theme: "night" }, tabs: ["note:x", "note:x"], preview: null, pinned: [], active: null },
      ],
    });
    expect(state.activeId).toBe("a");
    expect(state.essentials).toEqual(["note:a"]);
    expect(state.spaces[0]!.tabs).toEqual(["note:x"]);
  });

  it("rejects invalid v2 files", () => {
    expect(() => migrateSpacesFile({ version: 2, spaces: [{ id: "a" }], activeId: "a", essentials: [] })).toThrow(/invalid/);
    expect(() =>
      migrateSpacesFile({
        version: 2,
        activeId: "a",
        essentials: ["plain-id"],
        spaces: [],
      }),
    ).toThrow(/tab key/);
  });
});
