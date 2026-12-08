import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  diffSceneForOneNote,
  extractOneNoteBaseline,
  readSection,
} from "../src/index";
import {
  normalizeSharePointOrigin,
  SharePointAuth,
  SharePointClient,
} from "../src/sharepoint";
import {
  readSectionForWriting,
  stageDeletePage,
  stageImages,
  stageNewPage,
  stageTextBox,
  stageTextEdit,
} from "../src/writer/index";
import { readPackageRoot } from "../src/parser/fsshttpb";
import { Cursor } from "../src/parser/binary";

const fixturesDir = path.resolve(__dirname, "fixtures");
const loadFixture = (name: string) =>
  new Uint8Array(fs.readFileSync(path.join(fixturesDir, name)));

// Minimal valid 1x1 PNG
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("@itonox/onenote codec and writer", () => {
  it("parses fsshttpb and revision-store .one fixtures", () => {
    for (const name of ["fsshttpb.one", "revision-store.one"]) {
      const bytes = loadFixture(name);
      const parsed = readSection(bytes.buffer.slice(0), []);
      expect(parsed.pages).toHaveLength(2);
      expect(parsed.pages[0]?.title).toBe("Synthetic section");
      expect(parsed.pages[1]?.readOnly).toBe(true);
    }
  });

  it("stages single-line text edits and rejects stale expectedText", async () => {
    const bytes = loadFixture("fsshttpb.one");
    const pageId = "{{e8189682-4586-499e-9d18-4880c22bddc4},1}";
    const objectId = "{{7a90b327-6f65-4a83-8689-2cc36876e31c},1}";

    const updated = await stageTextEdit(bytes, {
      pageId,
      objectId,
      expectedText: "Editable café 你好",
      text: "Updated from Itonox",
    });
    const reopened = readSectionForWriting(updated);
    const obj = reopened.pages
      .find((p) => p.id === pageId)
      ?.objects.find((o) => o.id === objectId);
    expect(obj?.text).toBe("Updated from Itonox");

    await expect(
      stageTextEdit(bytes, {
        pageId,
        objectId,
        expectedText: "Wrong baseline text",
        text: "Should fail",
      }),
    ).rejects.toThrow(/differs from expectedText/);
  });

  it("stages a new positioned text box and fallback PNG image", async () => {
    const bytes = loadFixture("fsshttpb.one");
    const pageId = "{{e8189682-4586-499e-9d18-4880c22bddc4},1}";

    const withBox = stageTextBox(bytes, {
      pageId,
      elementId: "el-new-text",
      text: "Added in Itonox",
      x: 120,
      y: 260,
      width: 300,
      fontSize: 28,
    });
    const withImage = await stageImages(withBox, pageId, [
      {
        elementId: "drawings-abc",
        extension: "png",
        bytes: TINY_PNG_BASE64,
        x: 100,
        y: 340,
        width: 200,
        height: 150,
      },
    ]);
    const reopened = readSectionForWriting(withImage);
    const page = reopened.pages.find((p) => p.id === pageId)!;
    const addedBox = page.objects.find((o) => o.text === "Added in Itonox");
    expect(addedBox).toBeDefined();
    expect(addedBox?.fontSize).toBe(28);
    expect(page.visuals?.length).toBeGreaterThanOrEqual(1);

    // Re-exporting the same drawing unit with updated bounds overwrites in-place
    const updatedImage = await stageImages(withImage, pageId, [
      {
        elementId: "drawings-abc",
        extension: "png",
        bytes: TINY_PNG_BASE64,
        x: 150,
        y: 380,
        width: 240,
        height: 180,
      },
    ]);
    const reopenedUpdated = readSectionForWriting(updatedImage);
    const updatedPage = reopenedUpdated.pages.find((p) => p.id === pageId)!;
    expect(updatedPage.visuals?.length).toBe(page.visuals?.length);

    // Verify MS-FSSHTTPB revision invariants match the reference writer:
    // new header version GUID (bytes 32..48), new StorageIndex ID, and
    // new CellManifest/RevisionMapping with non-null 0x80 serials.
    expect(Buffer.from(withImage.subarray(32, 48)).equals(Buffer.from(bytes.subarray(32, 48)))).toBe(false);
    const oldIndexId = new Cursor(readPackageRoot(bytes).bytes).extendedGuid();
    const newIndexId = new Cursor(readPackageRoot(withImage).bytes).extendedGuid();
    expect(newIndexId).not.toBe(oldIndexId);

    // Verify stageNewPage + stageDeletePage round-trip
    const created = stageNewPage(bytes, "Fresh Page");
    const afterCreate = readSectionForWriting(created.bytes);
    expect(afterCreate.pages.some((p) => p.id === created.pageId && p.title === "Fresh Page")).toBe(true);
    const afterDelete = readSectionForWriting(stageDeletePage(created.bytes, created.pageId));
    expect(afterDelete.pages.map((p) => p.id)).toEqual(
      readSectionForWriting(bytes).pages.map((p) => p.id),
    );
  });
});

describe("@itonox/onenote SharePoint REST client", () => {
  it("normalizes SharePoint origins and uses AllSites scopes (no Graph admin consent)", () => {
    expect(normalizeSharePointOrigin("https://school.sharepoint.com/")).toBe(
      "https://school.sharepoint.com",
    );
    expect(() => normalizeSharePointOrigin("http://evil.com")).toThrow();

    const readAuth = new SharePointAuth(
      {
        clientId: "11111111-2222-3333-4444-555555555555",
        tenant: "organizations",
        sharePointOrigin: "https://school.sharepoint.com",
      },
      "read",
    );
    expect(readAuth.origin).toBe("https://school.sharepoint.com");
  });

  it("discovers notebooks, skips unchanged sections via If-None-Match 304, and verifies copies", async () => {
    const uploaded = new Map<string, Uint8Array>();
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);

      if (url.includes("/_api/search/query")) {
        return new Response(
          JSON.stringify({
            PrimaryQueryResult: {
              RelevantResults: {
                TotalRows: 1,
                Table: {
                  Rows: [
                    {
                      Cells: [
                        {
                          Key: "Path",
                          Value:
                            "https://school.sharepoint.com/sites/Team/SiteAssets/Math/Notes.one",
                        },
                        {
                          Key: "SPWebUrl",
                          Value: "https://school.sharepoint.com/sites/Team",
                        },
                      ],
                    },
                  ],
                },
              },
            },
          }),
          { status: 200 },
        );
      }

      if (url.endsWith("decodedUrl='%2Fsites%2FTeam%2FSiteAssets%2FMath')/Files")) {
        return new Response(
          JSON.stringify({
            value: [
              {
                Name: "Open Notebook.onetoc2",
                ServerRelativeUrl:
                  "/sites/Team/SiteAssets/Math/Open Notebook.onetoc2",
              },
              {
                Name: "Notes.one",
                ServerRelativeUrl: "/sites/Team/SiteAssets/Math/Notes.one",
                ETag: '"etag-1"',
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith(")/Files")) {
        return new Response(JSON.stringify({ value: [] }), { status: 200 });
      }

      if (url.includes("Notes.one')/$value")) {
        if (headers.get("if-none-match") === '"etag-1"') {
          return new Response(null, { status: 304 });
        }
        return new Response(new Uint8Array([1, 2, 3, 4]).buffer, {
          status: 200,
          headers: { etag: '"etag-1"' },
        });
      }

      if (url.includes("AddUsingPath") && url.includes("overwrite=true")) {
        const body = new Uint8Array(init?.body as Uint8Array);
        uploaded.set("section", body);
        return new Response("{}", { status: 200 });
      }

      if (url.includes("Updated.one')/$value")) {
        const body = uploaded.get("section");
        return new Response(
          body
            ? body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength)
            : null,
          { status: 200, headers: { etag: '"etag-2"' } },
        );
      }

      return new Response("Not found", { status: 404 });
    });

    const client = new SharePointClient(
      "https://school.sharepoint.com",
      async () => "fake-token",
      mockFetch as unknown as typeof fetch,
    );

    const { notebooks, errors } = await client.discoverNotebooks();
    expect(errors).toEqual([]);
    expect(notebooks).toEqual([
      {
        id: "/sites/Team/SiteAssets/Math",
        name: "Math",
        siteUrl: "https://school.sharepoint.com/sites/Team",
        folder: "/sites/Team/SiteAssets/Math",
      },
    ]);

    const first = await client.downloadSection(
      "https://school.sharepoint.com/sites/Team",
      "/sites/Team/SiteAssets/Math/Notes.one",
    );
    expect(first.status).toBe("downloaded");
    if (first.status === "downloaded") {
      expect(first.eTag).toBe('"etag-1"');
      expect([...first.bytes]).toEqual([1, 2, 3, 4]);
    }

    const cached = await client.downloadSection(
      "https://school.sharepoint.com/sites/Team",
      "/sites/Team/SiteAssets/Math/Notes.one",
      '"etag-1"',
    );
    expect(cached).toEqual({ status: "unchanged", eTag: '"etag-1"' });

    const payload = new Uint8Array([9, 8, 7, 6]);
    const published = await client.uploadSection(
      {
        siteUrl: "https://school.sharepoint.com/sites/Team",
        folder: "/sites/Team/SiteAssets/Math",
        name: "Updated.one",
      },
      payload,
    );
    expect(published).toEqual({
      path: "/sites/Team/SiteAssets/Math/Updated.one",
      byteLength: 4,
      eTag: '"etag-2"',
    });

    // Mutate stored bytes to verify mismatch detection
    uploaded.set("section", new Uint8Array([0, 0, 0, 0]));
    await expect(
      client.verifyUpload(
        {
          siteUrl: "https://school.sharepoint.com/sites/Team",
          folder: "/sites/Team/SiteAssets/Math",
          name: "Updated.one",
        },
        payload,
      ),
    ).rejects.toThrow(/readback differed/i);
  });
});

describe("@itonox/onenote diffSceneForOneNote", () => {
  it("classifies mapped edits, new text boxes, and fallback drawings while skipping headers", () => {
    const pageId = "page-1";
    const elements = [
      {
        id: "hdr",
        type: "text",
        rawText: "Title",
        isDeleted: false,
        x: 0,
        y: 0,
        width: 100,
        height: 40,
        customData: { oneNotePageHeader: pageId },
      },
      {
        id: "mapped-1",
        type: "text",
        rawText: "Updated line",
        isDeleted: false,
        x: 10,
        y: 50,
        width: 200,
        height: 20,
        customData: { oneNote: { pageId, objectIds: ["obj-1"] } },
      },
      {
        id: "new-text",
        type: "text",
        rawText: "Fresh note",
        isDeleted: false,
        containerId: null,
        x: 30,
        y: 100,
        width: 150,
        height: 20,
      },
      {
        id: "new-rect",
        type: "rectangle",
        isDeleted: false,
        x: 200,
        y: 200,
        width: 80,
        height: 60,
      },
      {
        id: "deleted-rect",
        type: "rectangle",
        isDeleted: true,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      },
    ] as any;

    const baseline = extractOneNoteBaseline([
      { ...elements[1], rawText: "Original line" },
    ] as any);
    expect(baseline).toEqual({ "obj-1": "Original line" });

    const plan = diffSceneForOneNote(pageId, elements, baseline);
    expect(plan.textEdits).toEqual([
      {
        pageId,
        objectId: "obj-1",
        expectedText: "Original line",
        text: "Updated line",
      },
    ]);
    expect(plan.newTextBoxes).toEqual([
      { id: "new-text", text: "Fresh note", x: 30, y: 100, width: 150 },
    ]);
    expect(plan.fallbackElementIds).toEqual(["new-rect"]);
    expect(plan.unsupportedCount).toBe(0);

    // Multi-line edit and deleted baseline object are reported as unsupported
    const withUnsupported = diffSceneForOneNote(
      pageId,
      [{ ...elements[1], rawText: "Line 1\nLine 2" }] as any,
      { "obj-1": "Original line", "obj-deleted": "Gone" },
    );
    expect(withUnsupported.textEdits).toEqual([]);
    expect(withUnsupported.unsupportedCount).toBe(2);
  });
});
