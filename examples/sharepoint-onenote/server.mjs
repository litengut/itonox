import { readdir, realpath } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { asTree, encodePath, sharePoint, tenantOrigin } from "./sharepoint.mjs";
import { driveEntries, oneDrive } from "./onedrive.mjs";
import { makeTestRevision } from "./test-revision.mjs";
import { cloudToken } from "./microsoft-session.mjs";
import { publishRevisionCopy } from "./publish-revision.mjs";
import { publishDrawing } from "./publish-drawing.mjs";
import { analyze, maxSectionBytes, sectionBytes } from "./analyze.mjs";

const port = Number(process.env.PORT ?? 4179);
const host = "127.0.0.1";
const tailnetHost = process.env.ONENOTE_TAILNET_HOST;
const tailnetLogin = process.env.ONENOTE_TAILNET_LOGIN;
const vault = process.env.ONENOTE_VAULT;
const localRoot = vault && resolve(vault, "OneNote");
const tokenFile = process.env.SHAREPOINT_TOKEN_FILE;
const assets = new Map([
  ["/", "index.html"], ["/app.js", "app.js"], ["/styles.css", "styles.css"], ["/report.js", "report.js"],
]);

async function localIndex() {
  if (!localRoot) return { entries: [], warning: "Set ONENOTE_VAULT to browse an existing Obsidian import." };
  const entries = [];
  const root = await realpath(localRoot).catch(() => null);
  if (!root || root !== await realpath(resolve(vault)) + sep + "OneNote") {
    throw new Error("The OneNote import folder is missing or points outside the selected vault.");
  }

  async function visit(directory) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if (item.name.startsWith(".") || ["_Images", "_PDFs"].includes(item.name)) continue;
      const file = join(directory, item.name);
      const path = "/" + relative(root, file);
      if (item.isDirectory()) {
        entries.push({ path, name: item.name, kind: directory === root ? "Notebook" : "Folder" });
        await visit(file);
      } else if (item.isFile() && item.name.endsWith(".excalidraw.md")) {
        const name = item.name.replace(/(?: · [a-f0-9]{8})?\.excalidraw\.md$/i, "");
        const href = "obsidian://open?" + new URLSearchParams({ path: file });
        entries.push({ path, name, kind: "Page", href });
      }
    }
  }
  await visit(root);
  return { entries };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function sharePointToken() {
  const token = await cloudToken("sharepoint", {
    override: process.env.SHAREPOINT_TOKEN, file: tokenFile,
  });
  if (!token) throw new Error("Set SHAREPOINT_TOKEN_FILE to a current delegated SharePoint token file.");
  return token;
}

let stagedSharePointCopy;

function testRevisionResponse({ bytes, marker, pageLinkId, pageTitle }, target) {
  const ticket = target && pageLinkId ? crypto.randomUUID() : null;
  if (ticket) {
    const copy = { ticket, target: { ...target, name: `test-revision-${ticket}.one` }, bytes, marker, pageLinkId, pageTitle, uploaded: false, uploading: false };
    stagedSharePointCopy = copy;
    setTimeout(() => {
      if (stagedSharePointCopy === copy) stagedSharePointCopy = undefined;
    }, 15 * 60_000).unref();
  }
  return new Response(bytes, { headers: {
    "Content-Type": "application/octet-stream",
    "Cache-Control": "no-store",
    "X-OneNote-Test-Marker": marker,
    ...(ticket ? { "X-OneNote-Push-Ticket": ticket } : {}),
  } });
}

const server = Bun.serve({
  hostname: host,
  port,
  idleTimeout: 0,
  maxRequestBodySize: maxSectionBytes,
  async fetch(request) {
    const url = new URL(request.url);
    // Browser navigation can load the shell, but only same-origin scripts may read private data.
    const stage = url.pathname === "/api/test-revision";
    const push = request.method === "POST" && url.pathname === "/api/push-test-revision";
    const drawing = request.method === "POST" && url.pathname === "/api/publish-drawing";
    const upload = request.method === "POST" && (url.pathname === "/api/analyze" || stage);
    const requestHost = request.headers.get("host");
    const tailnetUser = request.headers.get("Tailscale-User-Login");
    const local = requestHost === `${host}:${port}` && !tailnetUser &&
      !request.headers.has("X-Forwarded-Host");
    const authorizedTailnet = tailnetHost && tailnetLogin &&
      requestHost === tailnetHost && tailnetUser === tailnetLogin;
    if ((!local && !authorizedTailnet) || (request.method !== "GET" && !upload && !push && !drawing)) {
      return new Response(null, { status: 403 });
    }
    if (assets.has(url.pathname)) {
      const file = Bun.file(new URL(assets.get(url.pathname), import.meta.url));
      return new Response(file, { headers: {
        "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
      } });
    }
    if (!url.pathname.startsWith("/api/")) return new Response(null, { status: 404 });
    if (request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin") return json({ error: "Open the prototype directly." }, 403);
    try {
      if (drawing) {
        if (!local || request.headers.has("origin") || request.headers.has("sec-fetch-site")) {
          return json({ error: "Export drawings from the Itonox desktop app on this Mac." }, 403);
        }
        if (request.headers.get("content-type") !== "image/png") {
          return json({ error: "The drawing must be a PNG image." }, 415);
        }
        return json(await publishDrawing({
          origin: tenantOrigin(process.env.SHAREPOINT_ORIGIN),
          token: await sharePointToken(),
          site: url.searchParams.get("site") ?? "",
          path: url.searchParams.get("path") ?? "",
          png: await sectionBytes(request.body),
          parserDirectory: process.env.ONENOTE_PARSER_DIR,
        }));
      }
      if (push) {
        const copy = stagedSharePointCopy;
        if (request.headers.has("X-OneNote-Overwrite")) {
          return json({ error: "Choose a separate test copy. Overwrite is unavailable." }, 409);
        }
        if (!copy || copy.ticket !== request.headers.get("X-OneNote-Push-Ticket") || copy.uploading) {
          return json({ error: "Stage a fresh SharePoint test copy or wait for the pending upload." }, 409);
        }
        copy.uploading = true;
        try {
          const token = await sharePointToken();
          if (!copy.uploaded) {
            await publishRevisionCopy(copy.target, copy.bytes, token);
            copy.uploaded = true;
          }
          const { origin, site, folder, name } = copy.target;
          const client = sharePoint(origin, token);
          const path = `${folder}/${name}`;
          const uploaded = await analyze(await client.downloadSection(site, path));
          if (!uploaded.pages.some(page => page.paragraphs.includes(copy.marker))) {
            throw new Error("The SharePoint file was uploaded, but readback did not recover its marker.");
          }
          const href = await client.sectionWebUrl(site, path, copy.pageLinkId, copy.pageTitle);
          if (stagedSharePointCopy === copy) stagedSharePointCopy = undefined;
          return json({ name: copy.target.name, href });
        } finally {
          copy.uploading = false;
        }
      }
      if (upload && !url.searchParams.has("source")) {
        if (request.headers.get("content-type") !== "application/octet-stream") return json({ error: "Choose a binary .one file." }, 415);
        const bytes = await sectionBytes(request.body);
        return stage ? testRevisionResponse(await makeTestRevision(bytes)) : json(await analyze(bytes));
      }
      if (url.pathname === "/api/local") return json(await localIndex());
      if (stage && (!upload || !["drive", "sharepoint"].includes(url.searchParams.get("source")))) {
        return json({ error: "Choose a OneNote section to stage a test revision." }, 400);
      }
      if (url.pathname === "/api/onedrive" || url.pathname === "/api/onedrive/analyze" ||
          (stage && url.searchParams.get("source") === "drive")) {
        const { client, driveId } = await oneDrive();
        const itemId = url.searchParams.get("item") ?? "root";
        if (stage || url.pathname.endsWith("/analyze")) {
          const name = url.searchParams.get("name");
          if (!/\.one$/i.test(name ?? "")) throw new Error("Choose a .one section file.");
          const parentId = url.searchParams.get("parent");
          if (stage && parentId) {
            const siblings = await client.listChildren(driveId, parentId);
            if (!driveEntries(siblings, "", parentId).some(item =>
              item.kind === "Section" && item.itemId === itemId && item.name === name)) {
              return json({ error: "The section is no longer in this OneDrive folder. Refresh and try again." }, 409);
            }
          }
          const result = await client.getVersionedBytes({
            driveId, itemId, name, notebookItemId: parentId === "root" ? undefined : parentId ?? undefined,
          });
          if (result.kind !== "downloaded") {
            throw new Error(result.reason ?? "OneDrive did not expose a downloadable section.");
          }
          return stage ? testRevisionResponse(await makeTestRevision(result.bytes)) :
            json(await analyze(result.bytes));
        }
        const items = await client.listChildren(driveId, itemId);
        return json({ entries: driveEntries(items, url.searchParams.get("path") ?? "", itemId) });
      }
      if (!stage && !["/api/search", "/api/folder", "/api/permissions", "/api/analyze"].includes(url.pathname)) {
        return json({ error: "Unknown route." }, 404);
      }
      const origin = tenantOrigin(process.env.SHAREPOINT_ORIGIN);
      const client = sharePoint(origin, await sharePointToken());
      const site = url.searchParams.get("site") ?? "";
      const path = url.searchParams.get("path") ?? "";
      if (stage) {
        const bytes = await client.downloadSection(site, path);
        return testRevisionResponse(await makeTestRevision(bytes), {
          source: "sharepoint", origin, site, folder: path.slice(0, path.lastIndexOf("/")),
        });
      }
      if (url.pathname === "/api/analyze") {
        return json(await analyze(await client.downloadSection(site, path)));
      }
      if (url.pathname === "/api/permissions") {
        return json(await client.permissions(site, path));
      }
      if (url.pathname === "/api/folder") {
        return json(await client.folder(site, path));
      }
      const result = await client.search();
      return json({ ...result, entries: asTree(result.entries), href: origin + encodePath("/sites/") });
    } catch (error) {
      if (error.status === 401 && url.pathname.startsWith("/api/onedrive")) {
        return json({ error: "Microsoft Graph returned HTTP 401. Refresh the OneDrive Graph token and retry." }, 401);
      }
      return json({ error: error.code ? "Could not read the configured local source." : error.message }, 400);
    }
  },
});

console.log(`SharePoint OneNote explorer · ${server.url}`);
