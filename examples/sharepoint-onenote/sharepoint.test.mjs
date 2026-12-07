import { expect, test } from "bun:test";
import { asTree, sharePoint } from "./sharepoint.mjs";

const origin = "https://example.sharepoint.com";
const site = "/sites/course";
const notebook = site + "/SiteAssets/Notebook";

test("search pages results and groups notebooks under /sites/ only", async () => {
  const calls = [];
  const row = (path, web = site) => ({
    Cells: [{ Key: "Path", Value: origin + path }, { Key: "SPWebUrl", Value: origin + web }],
  });
  const client = sharePoint(origin, "read-token", async (url, options) => {
    expect(options.headers.Authorization).toBe("Bearer read-token");
    const start = url.searchParams.get("startrow");
    calls.push(start);
    const Rows = start === "0" ? [
      row(notebook + "/Week%201.one"),
      row("/personal/private/notebook.one", "/personal/private"),
    ] : [row(notebook + "/Open%20Notebook.onetoc2")];
    return Response.json({ PrimaryQueryResult: { RelevantResults: { TotalRows: 3, Table: { Rows } } } });
  });

  const result = await client.search();
  expect(calls).toEqual(["0", "2"]);
  expect(result.truncated).toBe(false);
  expect(result.entries.map(entry => entry.name)).toEqual(["Week 1.one", "Open Notebook.onetoc2"]);
  expect(asTree(result.entries)).toContainEqual({ name: "Notebook", path: notebook, site, kind: "Notebook" });
});

test("folder lookup encodes ResourcePath and confines pagination to the selected site API", async () => {
  const path = notebook + "/100% #Teacher's";
  const urls = [];
  const client = sharePoint(origin, "read-token", async url => {
    urls.push(url.href);
    if (url.pathname.endsWith("/Folders")) {
      return Response.json({ value: [], "@odata.nextLink": "https://outside.example/steal" });
    }
    return Response.json({ value: [{ Name: "Lesson.one", ServerRelativeUrl: path + "/Lesson.one" }] });
  });

  const result = await client.folder(site, path);
  expect(urls.length).toBe(2);
  expect(urls[0]).toContain("100%25%20%23Teacher%27%27s");
  expect(result.entries[0].kind).toBe("Section");
  expect(result.warning).toContain("outside the requested API");
  await expect(client.folder(site, site + "/../other")).rejects.toThrow("decoded path");
});

test("checks edit access and inheritance using the exact section list item", async () => {
  const path = notebook + "/100% #Teacher's.one";
  let low = "5";
  let unique = false;
  const client = sharePoint(origin, "read-token", async url => {
    expect(url.pathname).toContain("/sites/course/_api/web/GetFileByServerRelativePath");
    expect(url.pathname).toContain("100%25%20%23Teacher%27%27s.one");
    expect(url.pathname.endsWith("/ListItemAllFields")).toBe(true);
    expect(url.searchParams.get("$select")).toContain("EffectiveBasePermissions");
    return Response.json({ EffectiveBasePermissions: { Low: low }, HasUniqueRoleAssignments: unique });
  });
  expect(await client.permissions(site, path)).toEqual({ canEdit: true, hasUniqueRoleAssignments: false });
  low = "1";
  unique = true;
  expect(await client.permissions(site, path)).toEqual({ canEdit: false, hasUniqueRoleAssignments: true });
  low = "";
  await expect(client.permissions(site, path)).rejects.toThrow("did not return");
  await expect(client.permissions(site, notebook + "/index.onetoc2")).rejects.toThrow("section file");
});
