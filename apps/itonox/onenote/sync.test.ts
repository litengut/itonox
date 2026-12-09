import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { diffSceneForOneNote } from "@itonox/onenote";
import { newNote, type Note } from "../src/notes";
import {
  ensureOneNoteTag,
  groupFallbackElements,
  mergeDownloadedSection,
  migrateLegacyOneNoteTags,
  oneNoteTags,
  reconcilePulledCanvas,
  replaceOneNoteTags,
  stampSyncedElements,
} from "./sync";
import type { DownloadedSection } from "./types";

const fixtureBytes = new Uint8Array(
  fs.readFileSync(
    path.resolve(
      __dirname,
      "../../../packages/itonox-onenote/tests/fixtures/fsshttpb.one",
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

describe("apps/itonox/onenote/sync", () => {
  it("formats built-in nested tags and preserves user-added tags", () => {
    expect(oneNoteTags("Work Notes", ["Q1"], "My Section")).toEqual([
      "onenote",
      "work-notes",
      "q1",
      "my-section",
    ]);
    // Legacy path tags are migrated to flat per-level tags
    expect(
      replaceOneNoteTags(
        ["important", "onenote/old/section", "project/alpha"],
        ["onenote", "work-notes", "roadmap"],
      ),
    ).toEqual([
      "important",
      "project/alpha",
      "onenote",
      "work-notes",
      "roadmap",
    ]);
    // Tags of the previous location are replaced, user tags stay
    expect(
      replaceOneNoteTags(
        ["onenote", "old", "section", "exam"],
        ["onenote", "new", "section"],
        { notebookName: "Old", groupPath: [], sectionName: "Section" },
      ),
    ).toEqual(["exam", "onenote", "new", "section"]);
  });

  it("migrates legacy onenote path tags to flat per-level tags", () => {
    const linked = newNote("canvas", "Linked");
    linked.tags = ["exam", "onenote/old-path/section"];
    linked.oneNote = {
      siteUrl: "",
      notebookId: "nb",
      notebookName: "Mathe LK",
      sectionPath: "/a.one",
      sectionName: "EVA Aufgaben",
      groupPath: ["Max M"],
      pageId: "p",
      revision: "r",
      baselineText: {},
      lastSyncedAt: 0,
    } as Note["oneNote"];
    const tagOnly = newNote("markdown", "Tag only");
    tagOnly.tags = ["onenote/work-notes/q1/roadmap"];
    const untouched = newNote("markdown", "Plain");
    untouched.tags = ["personal"];

    const [a, b, c] = migrateLegacyOneNoteTags([linked, tagOnly, untouched]);
    expect(a!.tags).toEqual([
      "exam",
      "onenote",
      "mathe-lk",
      "max-m",
      "eva-aufgaben",
    ]);
    expect(b!.tags).toEqual(["onenote", "work-notes", "q1", "roadmap"]);
    expect(c).toBe(untouched);
  });

  it("gives every OneNote-linked note its onenote tag back", () => {
    const linked = newNote("canvas", "Linked");
    linked.tags = ["mathe"];
    linked.oneNote = { sectionName: "EVA" } as Note["oneNote"];
    const tagged = newNote("canvas", "Tagged");
    tagged.tags = ["OneNote"];
    tagged.oneNote = linked.oneNote;
    const local = newNote("markdown", "Local");
    local.tags = ["mathe"];

    const [a, b, c] = ensureOneNoteTag([linked, tagged, local]);
    expect(a!.tags).toEqual(["mathe", "onenote"]);
    expect(a!.updated).toBe(linked.updated);
    expect(b).toBe(tagged);
    expect(c).toBe(local);
  });

  it("imports pages as tagged notes, skips unchanged revisions, and handles renames without duplicating", async () => {
    const localNote = newNote("markdown", "My Local Note");
    localNote.tags = ["personal"];

    const first = await mergeDownloadedSection([localNote], makeSection());
    expect(first.imported).toBe(2);
    expect(first.updated).toBe(0);
    expect(first.notes).toHaveLength(3);
    expect(first.notes.some((n) => n.id === localNote.id)).toBe(true);

    const imported = first.notes.find((n) => n.title === "Synthetic section")!;
    expect(imported.tags).toEqual(["onenote", "work-notes", "roadmap"]);
    expect(imported.oneNote?.pageId).toBe(
      "{{e8189682-4586-499e-9d18-4880c22bddc4},1}",
    );
    expect(Object.values(imported.oneNote?.baselineText ?? {})).toContain(
      "Editable café 你好",
    );

    // User adds a custom tag locally
    const withUserTag = first.notes.map((n) =>
      n.id === imported.id
        ? { ...n, tags: [...(n.tags ?? []), "exam/physics"] }
        : n,
    );

    // Re-sync unchanged section -> skips conversion
    const second = await mergeDownloadedSection(withUserTag, makeSection());
    expect(second.imported).toBe(0);
    expect(second.updated).toBe(0);
    expect(second.unchanged).toBe(2);
    expect(second.notes).toHaveLength(3);

    // Rename notebook and section -> updates managed tag in place, keeps user tag, no duplicates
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
    expect(updatedNote.tags).toEqual([
      "exam/physics",
      "onenote",
      "school-2026",
      "physics",
      "renamed",
    ]);
    expect(updatedNote.oneNote?.sectionName).toBe("Renamed");
  });

  it("preserves local edits on remote conflict and clusters distant fallback drawings separately", async () => {
    const first = await mergeDownloadedSection([], makeSection());
    const imported = first.notes.find((n) => n.title === "Synthetic section")!;

    // Simulate a local unpublished drawing + stale revision so remote looks newer
    const editedLocally = first.notes.map((n) =>
      n.id === imported.id
        ? {
            ...n,
            elements: [
              ...n.elements,
              {
                id: "local-sketch",
                type: "rectangle",
                isDeleted: false,
                x: 50,
                y: 50,
                width: 80,
                height: 60,
              } as any,
            ],
            oneNote: { ...n.oneNote!, revision: "older-remote-rev" },
          }
        : n,
    );

    const synced = await mergeDownloadedSection(editedLocally, makeSection());
    expect(synced.conflicts).toBe(1);
    // Original note retains local sketch untouched
    const kept = synced.notes.find((n) => n.id === imported.id)!;
    expect(kept.elements.some((e) => e.id === "local-sketch")).toBe(true);
    // Remote update is added as a separate conflict copy
    const conflict = synced.notes.find(
      (n) => n.title === "Synthetic section (OneNote conflict)",
    );
    expect(conflict).toBeDefined();
    expect(conflict?.tags).toContain("onenote-conflict");

    // Grouping keeps bound labels with their container while leaving independent elements separate
    const units = groupFallbackElements([
      { id: "rect", x: 0, y: 0, width: 100, height: 60 },
      { id: "label", containerId: "rect", x: 10, y: 20, width: 80, height: 20 },
      { id: "other", x: 120, y: 20, width: 50, height: 50 },
    ] as any);
    expect(units).toHaveLength(2);
    expect(units[0]!.elements.map((e) => e.id)).toEqual(["rect", "label"]);
    expect(units[1]!.elements.map((e) => e.id)).toEqual(["other"]);
  });

  it("maps pushed Excalidraw drawings to OneNote PNGs and preserves real elements (applying moves) on pull", () => {
    const pageId = "page-1";
    const oneNoteImgId = "{{aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa},1}";
    const arrow: any = {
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
    };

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
    const pulledPng: any = {
      id: "pulled-img-1",
      type: "image",
      fileId: "file-png-1",
      isDeleted: false,
      x: 136,
      y: 221,
      width: 88,
      height: 38,
      customData: { oneNote: { pageId, objectId: oneNoteImgId } },
    };
    const reconciled = reconcilePulledCanvas(
      stamped.elements,
      {},
      [pulledPng],
      { "file-png-1": { id: "file-png-1", dataURL: "data:image/png;base64,AA==", mimeType: "image/png" } as any },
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
});
