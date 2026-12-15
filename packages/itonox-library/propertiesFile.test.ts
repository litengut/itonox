import { describe, expect, it } from "vitest";
import { mergePropertyConfigs, migratePropertiesFile } from "./propertiesFile";

const legacy = {
  version: 2,
  hiddenOverviewTags: ["archive"],
  migrated: ["magic-tags-to-properties"],
  categories: [{ tag: "work", color: "Sky", icon: "Work" }, "home"],
  definitions: [
    {
      id: "tags",
      key: "tags",
      name: "Tags",
      type: "multi-select",
      builtIn: true,
      showOnCard: true,
      hideWhenEmpty: false,
      options: [{ id: "idea", name: "idea", color: "emerald-500", icon: "Idea" }],
    },
    { id: "created", key: "created", name: "Created", type: "automatic", builtIn: true },
    { id: "type", key: "type", name: "Type", type: "select", builtIn: true, source: "computed" },
    {
      id: "p1",
      key: "priority",
      name: "Priority",
      type: "select",
      options: [{ id: "o1", name: "High", color: "red-500" }, { id: "o2", name: "Low" }],
    },
    { id: "p2", key: "scores", name: "Scores", type: "array", itemType: "number", showOnCard: true },
    { id: "p3", key: "due", name: "Due", type: "date", hideWhenEmpty: true },
    { id: "bad", key: "bad", name: "Bad", type: "mystery" },
  ],
};

describe("migratePropertiesFile", () => {
  it("migrates a version 2 file to version 3", () => {
    const { config, legacy: wasLegacy } = migratePropertiesFile(legacy);
    expect(wasLegacy).toBe(true);
    expect(config.version).toBe(3);
    expect(config.hiddenOverviewTags).toEqual(["archive"]);
    expect(config.migrated).toEqual(["magic-tags-to-properties"]);
    expect(config.customTypes).toEqual([]);
    const byId = Object.fromEntries(config.properties.map((p) => [p.id, p]));
    // Automatic, derived and unknown-type entries are dropped.
    expect(Object.keys(byId).sort()).toEqual(["p1", "p2", "p3", "tags"]);
    expect(byId.tags).toMatchObject({
      owner: "property-types",
      showOnCard: true,
      hideWhenEmpty: false,
      type: {
        id: "multi-select",
        open: true,
        options: [
          { id: "idea", name: "idea", look: { color: "emerald-500", icon: "Idea" } },
          { id: "work", name: "work", look: { color: "sky-500", icon: "Work" } },
          { id: "home", name: "home" },
        ],
      },
    });
    expect(byId.p1).toMatchObject({
      owner: "user",
      access: "editable",
      type: {
        id: "select",
        options: [{ id: "o1", name: "High", look: { color: "red-500" } }, { id: "o2", name: "Low" }],
      },
    });
    expect(byId.p2?.type).toEqual({ id: "list", item: "number" });
    expect(byId.p3?.type).toEqual({ id: "date" });
  });

  it("reads version 3 as is and rejects other formats", () => {
    const v3 = {
      version: 3,
      properties: [
        { id: "a", key: "a", name: "A", type: { id: "text" }, access: "editable", owner: "user" },
      ],
      customTypes: [],
      hiddenOverviewTags: [],
    };
    expect(migratePropertiesFile(v3)).toEqual({ config: v3, legacy: false });
    expect(() => migratePropertiesFile({ version: 3, properties: "x" })).toThrow();
    expect(() => migratePropertiesFile({ version: 9, definitions: [] })).toThrow();
    expect(() => migratePropertiesFile([])).toThrow();
  });
});

describe("mergePropertyConfigs", () => {
  const property = (options: string[]) => ({
    id: "p",
    key: "p",
    name: "P",
    type: { id: "select", options: options.map((id) => ({ id, name: id })) },
    access: "editable" as const,
    owner: "user",
  });
  const config = (...properties: Parameters<typeof mergePropertyConfigs>[0]["properties"]) => ({
    version: 3 as const,
    properties,
    customTypes: [],
    hiddenOverviewTags: [],
  });
  it("adds remote options and properties, keeping local settings", () => {
    const merged = mergePropertyConfigs(config(property(["a"])), config(property(["a", "b"])));
    expect(merged.properties[0]?.type.options).toEqual([
      { id: "a", name: "a" },
      { id: "b", name: "b" },
    ]);
  });
  it("refuses a property whose type changed", () => {
    const text = { ...property([]), type: { id: "text" } };
    expect(() => mergePropertyConfigs(config(property(["a"])), config(text))).toThrow(/Conflicting/);
  });
  it("preserves remote IDs with conflicting names and merges hiddenOverviewTags", () => {
    const local = {
      ...config({
        id: "p",
        key: "p",
        name: "P",
        type: { id: "select", options: [{ id: "id-1", name: "High" }] },
        access: "editable" as const,
        owner: "user",
      }),
      hiddenOverviewTags: ["a"],
    };
    const remote = {
      ...config({
        id: "p",
        key: "p",
        name: "P",
        type: {
          id: "select",
          options: [
            { id: "id-2", name: "high" },
            { id: "id-3", name: "Low" },
          ],
        },
        access: "editable" as const,
        owner: "user",
      }),
      hiddenOverviewTags: ["b"],
    };
    const merged = mergePropertyConfigs(local, remote);
    expect(merged.properties[0]?.type.options).toEqual([
      { id: "id-1", name: "High" },
      { id: "id-2", name: "high (2)" },
      { id: "id-3", name: "Low" },
    ]);
    expect(merged.hiddenOverviewTags).toEqual(["a", "b"]);
  });
});
