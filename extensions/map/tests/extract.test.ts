import { describe, expect, it } from "vitest";
import { assembleNote, type Note } from "@itonox/core/notes";
import type { SavedProperty } from "@itonox/core/properties";
import { createTestCatalog } from "@itonox/property-types/testing";
import { runQueryPipeline } from "@itonox/query/pipeline";
import { parseUnifiedQuery } from "@itonox/query/unifiedQuery";
import {
  extractMapNotes,
  listRingProperties,
  listRingPropertyValues,
} from "../src/extract";

const userProp = (
  id: string,
  key: string,
  name: string,
  type: SavedProperty["type"],
): SavedProperty => ({
  id,
  key,
  name,
  type,
  owner: "user",
  access: "editable",
});

function makeCatalog() {
  const { catalog } = createTestCatalog({
    saved: [
      userProp("tags", "tags", "Tags", {
        id: "multi-select",
        options: [
          { id: "food", name: "food", look: { color: "orange-500" } },
          { id: "favorite", name: "favorite", look: { color: "pink-500" } },
          { id: "restaurant", name: "restaurant", look: { color: "amber-500" } },
          { id: "activity", name: "activity", look: { color: "sky-500" } },
        ],
      }),
      userProp("status", "status", "Status", {
        id: "select",
        options: [
          { id: "visited", name: "Visited", look: { color: "emerald-500" } },
          { id: "want", name: "Want to go", look: { color: "sky-500" } },
        ],
      }),
      userProp("done", "done", "Done", { id: "checkbox" }),
      userProp("location", "location", "Location", { id: "text" }),
      userProp("preview", "preview", "Preview", { id: "text" }),
    ],
  });
  return catalog;
}

function makeNote(
  id: string,
  title: string,
  props: Record<string, unknown> = {},
): Note {
  return assembleNote(
    id,
    {
      kind: "markdown",
      title,
      created: 1_700_000_000_000,
      modified: 1_700_000_000_000,
      ...props,
    } as Note["properties"],
    { markdown: "" },
  );
}

describe("extractMapNotes ring colors", () => {
  const catalog = makeCatalog();

  it("uses tag colors by default and supports multiple tags per note", () => {
    const notes = [
      makeNote("n1", "Bistro", {
        location: "48.8566, 2.3522",
        tags: ["food", "favorite"],
      }),
      makeNote("n2", "Museum", {
        location: "48.8606, 2.3376",
        tags: ["culture"],
      }),
      makeNote("n3", "Untagged", {
        location: "48.8584, 2.2945",
      }),
    ];

    const items = extractMapNotes(notes, catalog);
    expect(items).toHaveLength(3);

    expect(items[0]!.ringColors).toEqual(["#f97316", "#ec4899"]);
    expect(items[0]!.ringLabels).toEqual([
      { label: "food", colorHex: "#f97316" },
      { label: "favorite", colorHex: "#ec4899" },
    ]);
    expect(items[0]!.accentHex).toBe("#f97316");

    expect(items[1]!.ringColors).toHaveLength(1);
    expect(items[1]!.ringLabels?.[0]?.label).toBe("culture");

    expect(items[2]!.ringColors).toBeUndefined();
    expect(items[2]!.ringLabels).toBeUndefined();
  });

  it("switches ring colors to any selected property (select, checkbox, or none)", () => {
    const note = makeNote("n1", "Cafe", {
      location: "48.8566, 2.3522",
      tags: ["food"],
      status: "visited",
      done: true,
    });

    const byStatus = extractMapNotes([note], catalog, { ringPropertyId: "status" });
    expect(byStatus[0]!.ringColors).toEqual(["#10b981"]);
    expect(byStatus[0]!.ringLabels).toEqual([
      { label: "Visited", colorHex: "#10b981" },
    ]);

    const byCheckbox = extractMapNotes([note], catalog, { ringPropertyId: "done" });
    expect(byCheckbox[0]!.ringColors).toEqual(["#10b981"]);
    expect(byCheckbox[0]!.ringLabels).toEqual([
      { label: "Yes", colorHex: "#10b981" },
    ]);

    const disabled = extractMapNotes([note], catalog, { ringPropertyId: null });
    expect(disabled[0]!.ringColors).toBeUndefined();
    expect(disabled[0]!.ringLabels).toBeUndefined();
  });

  it("lists ring properties with tags first and excludes location/preview", () => {
    const props = listRingProperties(catalog);
    const ids = props.map((p) => p.id);
    expect(ids[0]).toBe("tags");
    expect(ids).toContain("status");
    expect(ids).toContain("done");
    expect(ids).not.toContain("location");
    expect(ids).not.toContain("preview");
  });

  it("filters map notes cleanly with unified queries", () => {
    const notes = [
      makeNote("n1", "Bistro", {
        location: "48.8566, 2.3522",
        tags: ["food", "favorite"],
        status: "visited",
      }),
      makeNote("n2", "Louvre", {
        location: "48.8606, 2.3376",
        tags: ["art"],
        status: "want",
      }),
    ];

    const parsed = parseUnifiedQuery("#food status:visited", catalog);
    expect(parsed.valid).toBe(true);
    const filtered = runQueryPipeline({ notes, parsed, catalog }).results.map(
      (hit) => hit.note,
    );
    const items = extractMapNotes(filtered, catalog);
    expect(items.map((i) => i.id)).toEqual(["n1"]);
  });

  it("limits outer ring to selected ringValues (e.g. restaurant and activity) and ignores other tags", () => {
    const notes = [
      makeNote("n1", "Ramen Shop", {
        location: "35.6762, 139.6503",
        tags: ["instagram", "tokyo", "restaurant"],
      }),
      makeNote("n2", "Kayaking", {
        location: "35.6895, 139.6917",
        tags: ["tokyo", "activity", "restaurant/ramen"],
      }),
      makeNote("n3", "Hotel", {
        location: "35.6586, 139.7454",
        tags: ["instagram", "tokyo"],
      }),
    ];

    const items = extractMapNotes(notes, catalog, {
      ringPropertyId: "tags",
      ringValues: ["restaurant", "activity"],
    });

    expect(items[0]!.ringLabels).toEqual([
      { label: "restaurant", colorHex: "#f59e0b" },
    ]);
    expect(items[0]!.ringColors).toEqual(["#f59e0b"]);

    expect(items[1]!.ringLabels?.map((r) => r.label)).toEqual([
      "activity",
      "restaurant/ramen",
    ]);

    // Hotel only has #instagram and #tokyo -> no outer ring color
    expect(items[2]!.ringColors).toBeUndefined();
    expect(items[2]!.ringLabels).toBeUndefined();

    const available = listRingPropertyValues(notes, catalog, "tags");
    const byLabel = new Map(available.map((v) => [v.label, v.count]));
    expect(byLabel.get("tokyo")).toBe(3);
    expect(byLabel.get("instagram")).toBe(2);
    expect(byLabel.get("restaurant")).toBe(1);
    expect(byLabel.get("activity")).toBe(1);
  });
});
