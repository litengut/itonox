import { elementSyncSignature } from "../src/format";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { describe, expect, it } from "vitest";
import type { Note } from "@itonox/core/notes";
import { withProp } from "@itonox/core/properties";
import { fixtureElement, testNote } from "@itonox/core/testing";
import { oneNoteMapping } from "../src/mappingDebug";

const pageId = "{page}";

function el(id: string, type: string, extra: Record<string, unknown> = {}) {
  return fixtureElement({
    id,
    type,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    angle: 0,
    strokeColor: "#000",
    backgroundColor: "transparent",
    isDeleted: false,
    ...extra,
  });
}

function stamped(element: ExcalidrawElement, objectId: string, unitKey: string) {
  return {
    ...element,
    customData: {
      oneNote: { pageId, objectId, unitKey, syncedSig: elementSyncSignature(element) },
    },
  } as ExcalidrawElement;
}

function linked(elements: ExcalidrawElement[], baselineText: Record<string, string>): Note {
  return withProp(
    testNote("page", { kind: "canvas", title: "Page" }, { elements, files: {} }),
    "onenote:link",
    {
      siteUrl: "https://example.sharepoint.com/sites/s",
      notebookId: "nb",
      notebookName: "Notebook",
      sectionPath: "/sites/s/nb/Section.one",
      sectionName: "Section",
      groupPath: [],
      pageId,
      revision: "r1",
      baselineText,
    },
  );
}

describe("oneNoteMapping", () => {
  it("reports each element's OneNote object and sync status", () => {
    const rect = stamped(el("rect", "rectangle"), "{img-1}", "el-rect");
    const moved = { ...stamped(el("ell", "ellipse"), "{img-2}", "el-ell"), x: 50 } as ExcalidrawElement;
    const text = (id: string, objectId: string, value: string) =>
      el(id, "text", {
        text: value,
        originalText: value,
        customData: { oneNote: { pageId, objectIds: [objectId] } },
      });
    const rows = oneNoteMapping(
      linked(
        [
          rect,
          moved,
          text("t1", "{o1}", "Same"),
          text("t2", "{o2}", "Edited"),
          el("img", "image", {
            customData: { oneNote: { pageId, objectId: "{img-3}", itonoxKey: "el-gone" } },
          }),
          el("new", "freedraw"),
        ],
        { "{o1}": "Same", "{o2}": "Original", "{o3}": "Removed" },
      ),
    );
    const byElement = (id: string) => rows.find((row) => row.elementIds.includes(id));

    expect(byElement("rect")).toMatchObject({ kind: "drawing", status: "synced", objectIds: ["{img-1}"], key: "el-rect" });
    expect(byElement("ell")).toMatchObject({ kind: "drawing", status: "pending" });
    expect(byElement("t1")).toMatchObject({ kind: "text", status: "synced", objectIds: ["{o1}"] });
    expect(byElement("t2")).toMatchObject({ kind: "text", status: "pending" });
    expect(byElement("img")).toMatchObject({ kind: "image", status: "orphan", key: "el-gone" });
    expect(byElement("new")).toMatchObject({ kind: "new", status: "pending" });
    expect(rows.find((row) => row.status === "missing")?.objectIds).toEqual(["{o3}"]);
  });

  it("keeps images whose drawing still exists as mapped", () => {
    const rows = oneNoteMapping(
      linked(
        [
          el("d1", "rectangle", { customData: { oneNote: { unitKey: "el-k" } } }),
          el("img", "image", {
            customData: { oneNote: { pageId, objectId: "{img}", itonoxKey: "el-k" } },
          }),
        ],
        {},
      ),
    );
    expect(rows.find((row) => row.kind === "image")?.status).toBe("synced");
  });
});
