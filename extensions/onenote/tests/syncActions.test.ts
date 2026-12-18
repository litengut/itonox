import { afterEach, describe, expect, it, vi } from "vitest";
import { isKind, type Note } from "@itonox/core/notes";
import { prop, withProp } from "@itonox/core/properties";
import { fixtureElement, testNote } from "@itonox/core/testing";
import { SharePointClient } from "../src/format/sharepoint";
import { pushSavedNotes, runFullOneNoteSync, type OneNoteSyncContext } from "../src/syncActions";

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
    const excluded = linkedNote("excluded", "local only");
    notes.push(withProp(excluded, "onenote:link", {
      ...prop(excluded, "onenote:link")!, notebookId: "unselected",
    }));
    const calls: string[] = [];
    const pushSection = vi.fn(async (req: { pageId: string }) => {
      calls.push(`push ${req.pageId}`);
      return { path: "p", name: "Roadmap.one", byteLength: 1, revision: "r2" };
    });
    bridge.oneNote = {
      state: async () => ({ signedInWrite: true, selectedNotebookIds: ["nb"] }),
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

it("uploads only saved pages and skips them on the next save after stamping", async () => {
  let notes = [linkedNote("saved", "edit"), linkedNote("other", "edit")];
  const push = vi.fn(async () => ({ path: "p", name: "Roadmap.one", byteLength: 1, revision: "r2" }));
  bridge.oneNote = { push };
  const ctx: OneNoteSyncContext = {
    getLatestNotes: () => notes,
    getActiveScene: () => { throw new Error("No canvas open"); },
    onCommitNotes: next => { notes = next; },
    onStatusMessage: () => {},
  };
  const state = {
    signedInRead: true, signedInWrite: true, selectedNotebookIds: ["nb"], notebooks: [],
    config: { clientId: "", tenant: "", sharePointOrigin: "" },
  };
  const ids = new Set(["saved"]);
  await pushSavedNotes(ctx, { ...state, signedInWrite: false }, ids, () => {});
  expect(push).not.toHaveBeenCalled();
  await pushSavedNotes(ctx, state, ids, () => {});
  await pushSavedNotes(ctx, state, ids, () => {});
  expect(push).toHaveBeenCalledTimes(1);
  expect(prop(notes[0]!, "onenote:link")?.revision).toBe("r2");
  expect(prop(notes[1]!, "onenote:link")?.revision).toBe("r1");
});

it("pull-only never uploads even with write access", async () => {
  const push = vi.fn();
  bridge.oneNote = {
    state: async () => ({ signedInWrite: true, selectedNotebookIds: ["nb"] }),
    push,
    "list-sections": async () => ({ sections: [], errors: [] }),
    ack: async () => ({}),
  };
  const result = await runFullOneNoteSync({
    getLatestNotes: () => [linkedNote("local", "edit")],
    getActiveScene: () => { throw new Error("No canvas open"); },
    onCommitNotes: () => {},
    onStatusMessage: () => {},
  }, () => {}, { pullOnly: true });
  expect(result.firstError).toBeUndefined();
  expect(push).not.toHaveBeenCalled();
});

it("marks all Excalidraw notes in a section read-only when the .one file is read-only or inaccessible", async () => {
  const locked1 = linkedNote("locked-1", "before");
  const locked2 = linkedNote("locked-2", "before");
  const denied = withProp(linkedNote("denied", "before"), "onenote:link", {
    ...prop(linkedNote("denied", "before"), "onenote:link")!,
    sectionPath: "/sites/Team/Work/Secret.one",
    sectionName: "Secret",
  });
  const editable = withProp(linkedNote("editable", "before"), "onenote:link", {
    ...prop(linkedNote("editable", "before"), "onenote:link")!,
    sectionPath: "/sites/Team/Work/Open.one",
    sectionName: "Open",
  });
  const blockedNb = withProp(linkedNote("blocked-nb", "before"), "onenote:link", {
    ...prop(linkedNote("blocked-nb", "before"), "onenote:link")!,
    notebookId: "nb-blocked",
    sectionPath: "/sites/Team/Blocked/Notes.one",
  });
  let notes: Note[] = [locked1, locked2, denied, editable, blockedNb];
  const reloaded: string[] = [];

  bridge.oneNote = {
    state: async () => ({ signedInWrite: true, selectedNotebookIds: ["nb", "nb-blocked"] }),
    "list-sections": async () => ({
      sections: [
        {
          notebookId: "nb",
          notebookName: "Work",
          siteUrl: "https://school.sharepoint.com/sites/Team",
          sectionPath: "/sites/Team/Work/Roadmap.one",
          sectionName: "Roadmap",
          groupPath: [],
        },
        {
          notebookId: "nb",
          notebookName: "Work",
          siteUrl: "https://school.sharepoint.com/sites/Team",
          sectionPath: "/sites/Team/Work/Secret.one",
          sectionName: "Secret",
          groupPath: [],
        },
        {
          notebookId: "nb",
          notebookName: "Work",
          siteUrl: "https://school.sharepoint.com/sites/Team",
          sectionPath: "/sites/Team/Work/Open.one",
          sectionName: "Open",
          groupPath: [],
        },
      ],
      errors: ['List notebook "Blocked": SharePoint request failed (HTTP 403).'],
      inaccessibleNotebookIds: ["nb-blocked"],
    }),
    "download-section": async (meta: { sectionPath: string }) => {
      if (meta.sectionPath.endsWith("Roadmap.one")) {
        return { status: "unchanged", readOnly: true };
      }
      if (meta.sectionPath.endsWith("Secret.one")) {
        return { status: "no-access", error: "SharePoint request failed (HTTP 403)." };
      }
      return { status: "unchanged", readOnly: false };
    },
    ack: async () => ({}),
  };

  await runFullOneNoteSync(
    {
      getLatestNotes: () => notes,
      activeNote: locked1,
      getActiveScene: () => ({ elements: [], files: {}, background: "#ffffff" }),
      onCommitNotes: (next) => {
        notes = next;
      },
      onReloadCanvas: (id) => {
        reloaded.push(id);
      },
      onStatusMessage: () => {},
    },
    () => {},
  );

  expect(notes.find((n) => n.id === "locked-1")?.properties?.["read-only"]).toBe(true);
  expect(notes.find((n) => n.id === "locked-2")?.properties?.["read-only"]).toBe(true);
  expect(notes.find((n) => n.id === "denied")?.properties?.["read-only"]).toBe(true);
  expect(notes.find((n) => n.id === "blocked-nb")?.properties?.["read-only"]).toBe(true);
  expect(notes.find((n) => n.id === "editable")?.properties?.["read-only"]).toBeUndefined();
  expect(reloaded).toEqual(["locked-1"]);
});

it("checks SharePoint EffectiveBasePermissions for section edit access", async () => {
  const site = "https://school.sharepoint.com/sites/Team";
  const path = "/sites/Team/Work/Roadmap.one";

  const withMask = (low: number, status = 200) =>
    new SharePointClient(
      "https://school.sharepoint.com",
      async () => "token",
      async (input) => {
        const url = new URL(String(input));
        expect(url.pathname).toContain("ListItemAllFields");
        expect(url.searchParams.get("$select")).toBe("EffectiveBasePermissions");
        if (status !== 200) return new Response("denied", { status });
        return Response.json({ EffectiveBasePermissions: { Low: low } });
      },
    );

  // Bit 3 (1 << 2 = 4) is EditListItems.
  expect(await withMask(1 << 2).isSectionReadOnly(site, path)).toBe(false);
  expect(await withMask(1).isSectionReadOnly(site, path)).toBe(true);
  expect(await withMask(0, 403).isSectionReadOnly(site, path)).toBe(true);
  expect(await withMask(0, 500).isSectionReadOnly(site, path)).toBeUndefined();
});
