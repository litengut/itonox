import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  diffSceneForOneNote,
  extractOneNoteBaseline,
  readSection,
} from "../src/format/index";
import {
  normalizeSharePointOrigin,
  SharePointAuth,
  SharePointClient,
} from "../src/format/sharepoint";
import {
  createPageWithOfficeImo,
  mutatePageWithOfficeImo,
  readSectionForWriting,
  stageDeletePage,
  stageImages,
  stageNewPage,
  stageTextBox,
  stageTextEdit,
} from "../src/format/writer/index";
import { parseSectionWithAttachments } from "../src/format/parser/index";
import { readRevisionStore } from "../src/format/parser/revision-store";

const fixturesDir = path.resolve(__dirname, "fixtures");
const loadFixture = (name: string) =>
  new Uint8Array(fs.readFileSync(path.join(fixturesDir, name)));

// Minimal valid 1x1 PNGs (two distinct payloads for image replacement verification)
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const TINY_PNG_RED_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function xorGuidStrings(a: string, b: string): string {
  const parse = (g: string) => {
    const clean = g.replace(/[{}-]/g, "");
    const bytes = new Uint8Array(16);
    // .NET Guid byte order: first 3 components little-endian, last 8 bytes big-endian
    const hex = (i: number) => parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    bytes[0] = hex(3); bytes[1] = hex(2); bytes[2] = hex(1); bytes[3] = hex(0);
    bytes[4] = hex(5); bytes[5] = hex(4);
    bytes[6] = hex(7); bytes[7] = hex(6);
    for (let i = 8; i < 16; i++) bytes[i] = hex(i);
    return bytes;
  };
  const ba = parse(a);
  const bb = parse(b);
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = ba[i]! ^ bb[i]!;
  const h = (n: number) => n.toString(16).padStart(2, "0");
  return [
    h(out[3]!) + h(out[2]!) + h(out[1]!) + h(out[0]!),
    h(out[5]!) + h(out[4]!),
    h(out[7]!) + h(out[6]!),
    h(out[8]!) + h(out[9]!),
    Array.from(out.slice(10), h).join(""),
  ].join("-");
}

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
      text: "Updated from Nox",
    });
    const reopened = readSectionForWriting(updated);
    const obj = reopened.pages
      .find((p) => p.id === pageId)
      ?.objects.find((o) => o.id === objectId);
    expect(obj?.text).toBe("Updated from Nox");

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

    const withBox = await stageTextBox(bytes, {
      pageId,
      elementId: "el-new-text",
      text: "Added in Nox",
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
    // The parser reads back which Nox drawing an image came from.
    expect(page.visuals?.some((v) => v.itonoxKey === "drawings-abc")).toBe(true);
    const addedBox = page.objects.find((o) => o.text === "Added in Nox");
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

    // Verify OfficeIMO emits valid RevisionStore .one output
    expect(reopenedUpdated.format).toBe("revision-store");

    // Verify stageNewPage + stageDeletePage round-trip
    const created = await stageNewPage(bytes, "Fresh Page");
    const afterCreate = readSectionForWriting(created.bytes);
    expect(afterCreate.pages.some((p) => p.id === created.pageId && p.title === "Fresh Page")).toBe(true);
    const afterDelete = readSectionForWriting(await stageDeletePage(created.bytes, created.pageId));
    expect(afterDelete.pages.map((p) => p.id)).toEqual(
      readSectionForWriting(bytes).pages.map((p) => p.id),
    );
  });

  it("constructs new pages and batch mutations with OfficeIMO returning parser-matching object IDs", async () => {
    const bytes = loadFixture("fsshttpb.one");

    const created = await createPageWithOfficeImo(bytes, {
      title: "OfficeIMO Created Page",
      newTextBoxes: [
        {
          elementId: "local-txt-1",
          text: "Hello from OfficeIMO",
          x: 96,
          y: 144,
          width: 320,
          fontSize: 24,
        },
      ],
      images: [
        {
          elementId: "local-img-1",
          extension: "png",
          bytes: TINY_PNG_BASE64,
          x: 96,
          y: 240,
          width: 192,
          height: 96,
        },
      ],
    });

    const parsedCreated = readSectionForWriting(created.bytes);
    const newPage = parsedCreated.pages.find((p) => p.id === created.pageId);
    expect(newPage).toBeDefined();
    expect(newPage?.title).toBe("OfficeIMO Created Page");

    const mappedTextId = created.mappedTextBoxes["local-txt-1"];
    const mappedImgId = created.mappedImages["local-img-1"];
    expect(mappedTextId).toBeTruthy();
    expect(mappedImgId).toBeTruthy();

    const parsedText = newPage?.objects.find((o) => o.id === mappedTextId);
    expect(parsedText?.text).toBe("Hello from OfficeIMO");
    expect(parsedText?.fontSize).toBe(24);
    expect(parsedText?.x).toBe(96);
    expect(parsedText?.y).toBe(144);

    const parsedVisual = newPage?.visuals?.find((v) => v.id === mappedImgId);
    expect(parsedVisual).toBeDefined();
    expect(parsedVisual?.x).toBe(96);
    expect(parsedVisual?.y).toBe(240);
    expect(parsedVisual?.width).toBe(192);
    expect(parsedVisual?.height).toBe(96);

    // Now edit that OfficeIMO-created text box and move the image in a single batch mutation
    const mutated = await mutatePageWithOfficeImo(created.bytes, {
      pageId: created.pageId,
      textEdits: [
        {
          pageId: created.pageId,
          objectId: mappedTextId!,
          expectedText: "Hello from OfficeIMO",
          text: "Edited after OfficeIMO round-trip",
        },
      ],
      images: [
        {
          elementId: "local-img-1",
          objectId: mappedImgId,
          extension: "png",
          bytes: TINY_PNG_BASE64,
          x: 144,
          y: 288,
          width: 240,
          height: 120,
        },
      ],
    });

    const parsedMutated = readSectionForWriting(mutated.bytes);
    const mutatedPage = parsedMutated.pages.find((p) => p.id === created.pageId)!;
    expect(mutatedPage.objects.find((o) => o.id === mappedTextId)?.text).toBe(
      "Edited after OfficeIMO round-trip",
    );
    expect(mutatedPage.visuals).toHaveLength(1);
    expect(mutatedPage.visuals?.[0]?.id).toBe(mappedImgId);
    expect(mutatedPage.visuals?.[0]?.x).toBe(144);
    expect(mutatedPage.visuals?.[0]?.y).toBe(288);
    expect(mutatedPage.visuals?.[0]?.width).toBe(240);
    expect(mutatedPage.visuals?.[0]?.height).toBe(120);

    // Untouched pages (including read-only page and bold formatting) are preserved
    expect(parsedMutated.pages).toHaveLength(3);
    const originalPage = parsedMutated.pages[0]!;
    expect(originalPage.title).toBe("Synthetic section");
    expect(
      originalPage.objects.some((o) => o.markdown?.includes("**Bold**")),
    ).toBe(true);
    expect(parsedMutated.pages[1]?.readOnly).toBe(true);

    // Desktop revision-store .one files also round-trip cleanly via OfficeIMO
    const desktopBytes = loadFixture("revision-store.one");
    const desktopCreated = await createPageWithOfficeImo(desktopBytes, {
      title: "Desktop Page",
      newTextBoxes: [
        {
          elementId: "desk-1",
          text: "Desktop paragraph",
          x: 48,
          y: 96,
          width: 240,
        },
      ],
    });
    const parsedDesktop = readSectionForWriting(desktopCreated.bytes);
    expect(parsedDesktop.format).toBe("revision-store");
    expect(
      parsedDesktop.pages.some(
        (p) =>
          p.id === desktopCreated.pageId &&
          p.title === "Desktop Page" &&
          p.objects.some((o) => o.text === "Desktop paragraph"),
      ),
    ).toBe(true);

    // Markdown body writes a single native OneNote outline with headings, rich runs, and lists
    const mdCreated = await createPageWithOfficeImo(bytes, {
      title: "Markdown Body",
      newTextBoxes: [
        {
          elementId: "md-body",
          text: "# Heading\nA **bold** and *italic* note with [link](https://example.com)\n- First item\n- Second item",
          x: 48,
          y: 120,
          width: 600,
          markdown: true,
        },
      ],
    });
    const parsedMd = readSectionForWriting(mdCreated.bytes);
    const mdPage = parsedMd.pages.find((p) => p.id === mdCreated.pageId)!;
    expect(mdPage.title).toBe("Markdown Body");
    expect(mdPage.objects.some((o) => o.markdown?.includes("**bold**"))).toBe(true);
    expect(mdPage.objects.some((o) => o.markdown?.includes("*italic*"))).toBe(true);
    expect(mdPage.objects.some((o) => o.text.includes("First item"))).toBe(true);
    expect(mdPage.objects.some((o) => o.link === "https://example.com")).toBe(true);
    // All paragraphs share one textBlock so canvas.ts projects them as one Excalidraw markdown element
    const blocks = new Set(mdPage.objects.map((o) => o.textBlock));
    expect(blocks.size).toBe(1);
  });

  it("resets image payload identity on replacement and patches cached PageMetaData GUIDs via XOR mask", async () => {
    const bytes = loadFixture("fsshttpb.one");
    const created = await createPageWithOfficeImo(bytes, {
      title: "Image & Metadata Check",
      images: [
        {
          elementId: "img-replace-1",
          extension: "png",
          bytes: TINY_PNG_BASE64,
          x: 48,
          y: 96,
          width: 96,
          height: 96,
        },
      ],
    });
    const mappedImgId = created.mappedImages["img-replace-1"]!;
    expect(mappedImgId).toBeTruthy();

    // Replace the image with a different PNG payload and verify the new bytes are stored
    const replaced = await mutatePageWithOfficeImo(created.bytes, {
      pageId: created.pageId,
      images: [
        {
          elementId: "img-replace-1",
          objectId: mappedImgId,
          extension: "png",
          bytes: TINY_PNG_RED_BASE64,
          x: 48,
          y: 96,
          width: 96,
          height: 96,
        },
      ],
    });
    const parsed = parseSectionWithAttachments(replaced.bytes, new Set());
    const page = parsed.snapshot.pages.find((p) => p.id === created.pageId)!;
    expect(page.visuals).toHaveLength(1);
    const visual = page.visuals![0]!;
    expect(visual.dataURL).toBe(`data:image/png;base64,${TINY_PNG_RED_BASE64}`);

    // Verify cached jcidPageMetaData GUIDs in SectionNode (0x60008) match XOR mask
    const store = readRevisionStore(replaced.bytes);
    const XOR_MASK = "22a8c031-3600-42ee-b714-d7acda2435e8";
    let checkedPairs = 0;
    for (const rev of store.current.values()) {
      for (const obj of rev.objects().values()) {
        if (obj.jcid !== 0x60008) continue;
        const spaceIds = obj.properties.get(0x2c001d63);
        const metaIds = obj.properties.get(0x24003442);
        if (!Array.isArray(spaceIds) || !Array.isArray(metaIds)) continue;
        const count = Math.min(spaceIds.length, metaIds.length);
        for (let i = 0; i < count; i++) {
          const sp = spaceIds[i]!;
          const mt = metaIds[i]!;
          const spGuid = sp.slice(2, 38);
          const mtGuid = mt.slice(2, 38);
          expect(mtGuid.toLowerCase()).toBe(xorGuidStrings(spGuid, XOR_MASK));
          checkedPairs++;
        }
      }
    }
    expect(checkedPairs).toBeGreaterThanOrEqual(3);
  });

  it("rejects oversized or malformed image payloads cleanly", async () => {
    const bytes = loadFixture("fsshttpb.one");
    const pageId = "{{e8189682-4586-499e-9d18-4880c22bddc4},1}";
    await expect(
      stageImages(bytes, pageId, [
        {
          elementId: "bad-img",
          extension: "png",
          bytes: Buffer.from("not-a-png").toString("base64"),
          x: 0,
          y: 0,
          width: 100,
          height: 100,
        },
      ]),
    ).rejects.toThrow(/does not match|do not match/i);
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
    ] as unknown as Parameters<typeof diffSceneForOneNote>[1];

    const baseline = extractOneNoteBaseline([
      { ...elements[1], rawText: "Original line" },
    ] as unknown as Parameters<typeof extractOneNoteBaseline>[0]);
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
      [{ ...elements[1], rawText: "Line 1\nLine 2" }] as unknown as Parameters<
        typeof diffSceneForOneNote
      >[1],
      { "obj-1": "Original line", "obj-deleted": "Gone" },
    );
    expect(withUnsupported.textEdits).toEqual([]);
    expect(withUnsupported.unsupportedCount).toBe(2);
  });
});
