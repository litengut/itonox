import { expect, test } from "bun:test";
import { publishRevisionCopy } from "./publish-revision.mjs";

test("OneDrive creates a separate file and withholds the bearer from the upload URL", async () => {
  const calls = [];
  await publishRevisionCopy({ source: "drive", parent: "parent", driveId: "drive", name: "Test copy.one" },
    Uint8Array.of(1, 2), "graph-token", async (url, init) => {
      calls.push([String(url), init]);
      return calls.length === 1 ? Response.json({ uploadUrl: "https://uploads.example/session" }) :
        Response.json({}, { status: 201 });
    });
  expect(calls[0][0]).toContain("items/parent:/Test%20copy.one:/createUploadSession");
  expect(JSON.parse(calls[0][1].body).item["@microsoft.graph.conflictBehavior"]).toBe("fail");
  expect(calls[1][1].headers.Authorization).toBeUndefined();
  expect(calls[1][1].headers["Content-Range"]).toBe("bytes 0-1/2");
});

test("SharePoint never overwrites an existing file", async () => {
  await publishRevisionCopy({
    source: "sharepoint", origin: "https://example.sharepoint.com", site: "/sites/Test",
    folder: "/sites/Test/Notebook #1", name: "Revision.one",
  }, Uint8Array.of(1), "sharepoint-token", async (url, init) => {
    expect(url).toContain("Notebook%20%231");
    expect(url).toContain("overwrite=false");
    expect(init.headers.Authorization).toBe("Bearer sharepoint-token");
    return Response.json({}, { status: 201 });
  });
});

test("overwrite targets one existing item and rejects a stale version", async () => {
  const target = { source: "drive", parent: "parent", driveId: "drive", itemId: "section", eTag: '"old-version"' };
  await expect(publishRevisionCopy(target, Uint8Array.of(1), "token", async (url, init) => {
    expect(url).toContain("/items/section/createUploadSession");
    expect(init.headers["If-Match"]).toBe('"old-version"');
    return Response.json({}, { status: 412 });
  }, true)).rejects.toThrow("source section changed");
  await expect(publishRevisionCopy({ ...target, eTag: "*" }, Uint8Array.of(1), "token", async () => {
    throw new Error("Should not send a request");
  }, true)).rejects.toThrow("usable source version");
});

test("SharePoint overwrite sends the staged file version to the exact section", async () => {
  await publishRevisionCopy({
    source: "sharepoint", origin: "https://example.sharepoint.com", site: "/sites/Test",
    path: "/sites/Test/Notebook #1/Original.one", eTag: '"original"',
  }, Uint8Array.of(1), "token", async (url, init) => {
    expect(url).toContain("Original.one')/$value");
    expect(init.headers["X-HTTP-Method"]).toBe("PUT");
    expect(init.headers["If-Match"]).toBe('"original"');
    return new Response(null, { status: 204 });
  }, true);
});
