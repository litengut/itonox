import { afterEach, describe, expect, it, vi } from "vitest";
import { isKind, type Note } from "@itonox/core/notes";
import { prop, withProp } from "@itonox/core/properties";
import { fixtureElement, testNote } from "@itonox/core/testing";
import { runFullOneNoteSync, type OneNoteSyncContext } from "../src/syncActions";

/** A handler with any parameters; declared as a method so typed mocks fit (bivariant). */
type Handler = { handler(...args: unknown[]): unknown }["handler"];

const bridge = vi.hoisted(() => {
  const oneNote: Record<string, Handler> = {};
  const bridge = {
    oneNote,
    ext: {
      invoke: (_id: string, method: string, ...args: unknown[]) => bridge.oneNote[method]!(...args),
    },
  };
  return bridge;
});
vi.mock("@itonox/core/bridge", () => ({ itonox: bridge }));

function linkedNote(id: string, text: string): Note {
  return withProp(
    testNote(
      id,
      { kind: "canvas", title: `Note ${id}` },
      {
        elements: [
          fixtureElement({
            id: `${id}-text`,
            type: "text",
            isDeleted: false,
            x: 0,
            y: 0,
            width: 100,
            height: 20,
            text,
            originalText: text,
            customData: { oneNote: { pageId: `page-${id}`, objectIds: [`obj-${id}`] } },
          }),
        ],
        files: {},
      },
    ),
    "onenote:link",
    {
      siteUrl: "https://school.sharepoint.com/sites/Team",
      notebookId: "nb",
      notebookName: "Work",
      sectionPath: "/sites/Team/Work/Roadmap.one",
      sectionName: "Roadmap",
      groupPath: [],
      pageId: `page-${id}`,
      revision: "r1",
      baselineText: { [`obj-${id}`]: "before" },
    },
  );
}

afterEach(() => {
  bridge.oneNote = {};
});

describe("runFullOneNoteSync", () => {
  it("uploads edits of every linked note before pulling, not just the open one", async () => {
    let notes = [
      linkedNote("open", "before"),
      linkedNote("closed", "edited offline"),
      linkedNote("same", "before"),
    ];
    const calls: string[] = [];
    const pushSection = vi.fn(async (req: { pageId: string }) => {
      calls.push(`push ${req.pageId}`);
      return { path: "p", name: "Roadmap.one", byteLength: 1, revision: "r2" };
    });
    bridge.oneNote = {
      state: async () => ({ signedInWrite: true }),
      push: pushSection,
      "list-sections": async () => {
        calls.push("pull");
        return { sections: [], errors: [] };
      },
      ack: async () => ({}),
    };
    const ctx: OneNoteSyncContext = {
      getLatestNotes: () => notes,
      activeNote: notes[0],
      getActiveScene: () => ({
        elements: isKind(notes[0]!, "canvas") ? notes[0]!.elements : [],
        files: {},
        background: "#ffffff",
      }),
      onCommitNotes: (next) => {
        notes = next;
      },
      onStatusMessage: () => {},
    };

    const result = await runFullOneNoteSync(ctx, () => {});

    // Only the note with local edits is uploaded, and before the pull.
    expect(calls).toEqual(["push page-closed", "pull"]);
    expect(pushSection.mock.calls[0]![0]).toMatchObject({
      textEdits: [{ objectId: "obj-closed", expectedText: "before", text: "edited offline" }],
    });
    // The upload becomes the new baseline, so the pull sees no local edits.
    const closed = notes.find((n) => n.id === "closed")!;
    expect(prop(closed, "onenote:link")?.baselineText).toEqual({
      "obj-closed": "edited offline",
    });
    expect(prop(closed, "onenote:link")?.revision).toBe("r2");
    expect(result.summary).toContain("uploaded 1 note");
  });
});
