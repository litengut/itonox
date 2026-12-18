import { prop, withProp } from "@itonox/core/properties";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { diffSceneForOneNote } from "../src/format";
import { conflictOf, isKind, noteTitle } from "@itonox/core/notes";
import { readTags, withTags } from "@itonox/query/tags";
import { binaryFile, fixtureElement, testNote } from "@itonox/core/testing";
import {
  groupFallbackElements,
  mergeDownloadedSection,
  hashIds,
  reconcilePulledCanvas,
  stampSyncedElements,
} from "../src/sync";
import type { DownloadedSection } from "../src/types";

const fixtureBytes = new Uint8Array(
  fs.readFileSync(
    path.resolve(
      __dirname,
      "./fixtures/fsshttpb.one",
    ),
  ),
);

function makeSection(
  overrides: Partial<DownloadedSection> = {},
): DownloadedSection {
  return {
    notebookId: "/sites/Team/SiteAssets/Work",
    notebookName: "Work Notes",
    siteUrl: "https://school.sharepoint.com/sites/Team",
    sectionPath: "/sites/Team/SiteAssets/Work/Roadmap.one",
    sectionName: "Roadmap",
    groupPath: [],
    eTag: '"v1"',
    bytes: fixtureBytes,
    ...overrides,
  };
}

describe("apps/nox/onenote/sync", () => {
  it("imports pages without managed tags, skips unchanged revisions, and handles renames without duplicating", async () => {
    const localNote = withTags(
      testNote("local", { kind: "markdown", title: "My Local Note" }, { text: "" }),
      ["personal"],
    );

    const first = await mergeDownloadedSection([localNote], makeSection());
    expect(first.imported).toBe(2);
    expect(first.updated).toBe(0);
    expect(first.notes).toHaveLength(3);
    expect(first.notes.some((n) => n.id === localNote.id)).toBe(true);

    const imported = first.notes.find((n) => noteTitle(n) === "Synthetic section")!;
    expect(readTags(imported)).toEqual([]);
    expect(imported).not.toHaveProperty("tags");
    expect(prop(imported, "onenote:link")?.pageId).toBe(
      "{{e8189682-4586-499e-9d18-4880c22bddc4},1}",
    );
    expect(Object.values(prop(imported, "onenote:link")?.baselineText ?? {})).toContain(
      "Editable café 你好",
    );

    // User adds a custom tag and property locally
    const withUserTag = first.notes.map((n) => {
      if (n.id !== imported.id) return n;
      const tagged = withTags(n, [...readTags(n), "exam/physics"]);
      return { ...tagged, properties: { ...tagged.properties, status: "draft" } };
    });

    // Re-sync unchanged section -> skips conversion
    const second = await mergeDownloadedSection(withUserTag, makeSection());
    expect(second.imported).toBe(0);
    expect(second.updated).toBe(0);
    expect(second.unchanged).toBe(2);
    expect(second.notes).toHaveLength(3);

    // Rename notebook and section -> updates the link in place, keeps user tag, no duplicates
    const renamed = await mergeDownloadedSection(
      withUserTag,
      makeSection({
        notebookName: "School 2026",
        sectionPath: "/sites/Team/SiteAssets/Work/Renamed.one",
        sectionName: "Renamed",
        groupPath: ["Physics"],
      }),
    );
    expect(renamed.imported).toBe(0);
    expect(renamed.updated).toBe(0);
    expect(renamed.unchanged).toBe(2);
    expect(renamed.notes).toHaveLength(3);

    const updatedNote = renamed.notes.find((n) => n.id === imported.id)!;
    expect(updatedNote.properties?.status).toBe("draft");
    expect(readTags(updatedNote)).toEqual(["exam/physics"]);
    expect(prop(updatedNote, "onenote:link")).toMatchObject({
      notebookName: "School 2026",
      groupPath: ["Physics"],
      sectionName: "Renamed",
    });
  });

  it("preserves local edits on remote conflict and clusters distant fallback drawings separately", async () => {
    const first = await mergeDownloadedSection([], makeSection());
    const imported = first.notes.find((n) => noteTitle(n) === "Synthetic section")!;

    // Simulate a local unpublished drawing + stale revision so remote looks newer
    const editedLocally = first.notes.map((n) => {
      if (n.id !== imported.id || !isKind(n, "canvas")) return n;
      const link = prop(n, "onenote:link")!;
      return withProp(
        {
          ...n,
          elements: [
            ...n.elements,
            fixtureElement({
              id: "local-sketch",
              type: "rectangle",
              isDeleted: false,
              x: 50,
              y: 50,
              width: 80,
              height: 60,
            }),
          ],
        },
        "onenote:link",
        { ...link, revision: "older-remote-rev" },
      );
    });

    const synced = await mergeDownloadedSection(editedLocally, makeSection());
    expect(synced.conflicts).toBe(1);
    // Original note retains local sketch untouched
    const kept = synced.notes.find((n) => n.id === imported.id)!;
    expect(
      isKind(kept, "canvas") && kept.elements.some((e) => e.id === "local-sketch"),
    ).toBe(true);
    // Remote update is added as a separate conflict copy
    const conflict = synced.notes.find(
      (n) => noteTitle(n) === "Synthetic section (OneNote conflict)",
    );
    expect(conflict).toBeDefined();
    expect(conflictOf(conflict!)?.of).toBe(imported.id);

    // Grouping keeps bound labels with their container while leaving independent elements separate
    const units = groupFallbackElements([
      fixtureElement({ id: "rect", type: "rectangle", x: 0, y: 0, width: 100, height: 60 }),
      fixtureElement({ id: "label", type: "text", containerId: "rect", x: 10, y: 20, width: 80, height: 20 }),
      fixtureElement({ id: "other", type: "rectangle", x: 120, y: 20, width: 50, height: 50 }),
    ]);
    expect(units).toHaveLength(2);
    expect(units[0]!.elements.map((e) => e.id)).toEqual(["rect", "label"]);
    expect(units[1]!.elements.map((e) => e.id)).toEqual(["other"]);
  });

  it("marks read-only pages with the read-only property and backfills unchanged notes", async () => {
    const first = await mergeDownloadedSection([], makeSection());
    const editable = first.notes.find(
      (note) => noteTitle(note) === "Synthetic section",
    )!;
    const readOnly = first.notes.find((note) => note.id !== editable.id)!;
    expect(editable.properties?.["read-only"]).toBeUndefined();
    expect(readOnly.properties?.["read-only"]).toBe(true);

    const cleared = first.notes.map((note) =>
      note.id === readOnly.id ? withProp(note, "read-only", undefined) : note,
    );
    const second = await mergeDownloadedSection(cleared, makeSection());
    expect(second.unchanged).toBe(2);
    expect(second.updated).toBe(0);
    expect(
      second.notes.find((note) => note.id === readOnly.id)!.properties?.["read-only"],
    ).toBe(true);
    expect(
      second.notes.find((note) => note.id === editable.id)!.properties?.["read-only"],
    ).toBeUndefined();
  });

  it("marks all pages in a section read-only when the .one file has no edit access", async () => {
    const first = await mergeDownloadedSection([], makeSection({ readOnly: true }));
    expect(first.notes).toHaveLength(2);
    for (const note of first.notes) {
      expect(note.properties?.["read-only"]).toBe(true);
    }

    // Backfills unchanged notes when an already-synced section loses edit access.
    const editableFirst = await mergeDownloadedSection([], makeSection());
    const editable = editableFirst.notes.find(
      (note) => noteTitle(note) === "Synthetic section",
    )!;
    expect(editable.properties?.["read-only"]).toBeUndefined();

    const lostAccess = await mergeDownloadedSection(
      editableFirst.notes,
      makeSection({ readOnly: true }),
    );
    expect(lostAccess.unchanged).toBe(2);
    expect(
      lostAccess.notes.find((note) => note.id === editable.id)!.properties?.["read-only"],
    ).toBe(true);
  });

  it("maps pushed Excalidraw drawings to OneNote PNGs and preserves real elements (applying moves) on pull", () => {
    const pageId = "page-1";
    const oneNoteImgId = "{{aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa},1}";
    const arrow = fixtureElement({
      id: "arrow-1",
      type: "arrow",
      isDeleted: false,
      x: 100,
      y: 200,
      width: 80,
      height: 30,
      angle: 0,
      strokeColor: "#1e1e1e",
      backgroundColor: "transparent",
      points: [
        [0, 0],
        [80, 30],
      ],
    });

    // 1. After push, stampSyncedElements links arrow-1 to its OneNote image objectId
    const stamped = stampSyncedElements(
      [arrow],
      pageId,
      {},
      {
        path: "/s/Test.one",
        name: "Test.one",
        byteLength: 100,
        mappedImages: { "el-arrow": oneNoteImgId },
      },
      [{ unitKey: "el-arrow", elementIds: ["arrow-1"], x: 96, y: 196 }],
    );

    // 2. diffSceneForOneNote now sees 0 unsynced changes
    const diffAfterPush = diffSceneForOneNote(pageId, stamped.elements, {});
    expect(diffAfterPush.fallbackElementIds).toEqual([]);

    // 3. OneNote pulls back the PNG moved by (+40, +25)
    const pulledPng = fixtureElement({
      id: "pulled-img-1",
      type: "image",
      fileId: "file-png-1",
      isDeleted: false,
      x: 136,
      y: 221,
      width: 88,
      height: 38,
      customData: { oneNote: { pageId, objectId: oneNoteImgId } },
    });
    const reconciled = reconcilePulledCanvas(
      stamped.elements,
      {},
      [pulledPng],
      { "file-png-1": binaryFile("file-png-1", "data:image/png;base64,AA==") },
    );

    // Real Excalidraw arrow is kept (not the flat PNG), shifted by (+40, +25), and PNG file dropped
    expect(reconciled.elements).toHaveLength(1);
    expect(reconciled.elements[0]!.type).toBe("arrow");
    expect(reconciled.elements[0]!.id).toBe("arrow-1");
    expect(reconciled.elements[0]!.x).toBe(140);
    expect(reconciled.elements[0]!.y).toBe(225);
    expect(reconciled.files["file-png-1"]).toBeUndefined();

    // Still 0 unsynced changes after reconciling the move from OneNote
    expect(diffSceneForOneNote(pageId, reconciled.elements, {}).fallbackElementIds).toEqual([]);
  });

  it("maps PNGs back to drawings that lost their stamps using the image's itonox key", () => {
    const pageId = "page-1";
    const line = (id: string, x: number) =>
      fixtureElement({
      id,
      type: "line",
      isDeleted: false,
      x,
      y: 50,
      width: 40,
      height: 10,
      angle: 0,
      groupIds: [],
      points: [
        [0, 0],
        [40, 10],
      ],
      });
    // No OneNote stamps: e.g. the canvas saved over them before the fix.
    const local = [line("a", 10), line("b", 200)];
    const png = (id: string, key: string, x: number) =>
      fixtureElement({
      id: `img-${id}`,
      type: "image",
      fileId: `file-${id}`,
      isDeleted: false,
      x,
      y: 46,
      width: 48,
      height: 18,
      customData: {
        oneNote: { pageId, objectId: `obj-${id}`, itonoxKey: key },
      },
      });
    const file = (id: string) => binaryFile(`file-${id}`, "data:image/png;base64,AA==");
    const reconciled = reconcilePulledCanvas(
      local,
      {},
      [
        // First upload names a drawing after its first element...
        png("a", "el-a", 6),
        // ...later pushes after a hash of its element ids.
        png("b", `el-${hashIds(["b"])}`, 196),
        // A PNG not uploaded by Nox stays an image.
        {
          ...png("c", "", 400),
          customData: { oneNote: { pageId, objectId: "obj-c" } },
        },
      ],
      { "file-a": file("a"), "file-b": file("b"), "file-c": file("c") },
    );

    expect(reconciled.elements.map((el) => el.id)).toEqual(["a", "b", "img-c"]);
    expect(Object.keys(reconciled.files)).toEqual(["file-c"]);
    expect(reconciled.elements[0]!.customData?.oneNote).toMatchObject({
      pageId,
      objectId: "obj-a",
      unitKey: "el-a",
    });
    // Stamped again: nothing left to upload, and the next pull matches by objectId.
    expect(
      diffSceneForOneNote(pageId, reconciled.elements.slice(0, 2), {})
        .fallbackElementIds,
    ).toEqual([]);
  });
});
