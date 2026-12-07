import { sectionBytes } from "./analyze.mjs";

const sitePath = /^\/sites\/[^/]+(?:\/|$)/i;
const isOneNote = /\.(one|onetoc2)$/i;

export function tenantOrigin(value) {
  const origin = value?.trim().replace(/\/$/, "");
  if (!/^https:\/\/[a-z\d-]+\.sharepoint\.com$/i.test(origin ?? "")) {
    throw new Error("Configure SHAREPOINT_ORIGIN with your SharePoint tenant’s HTTPS origin.");
  }
  return new URL(origin).origin;
}

function relativePath(path) {
  if (!sitePath.test(path) || /[\\\u0000-\u001f]/.test(path) ||
      path.split("/").slice(1).some(part => !part || part === "." || part === "..")) {
    throw new Error("Use a decoded path beginning with /sites/<site>.");
  }
  return path;
}

export const encodePath = path => path.split("/").map(encodeURIComponent).join("/");
const parent = path => path.slice(0, path.lastIndexOf("/"));
const nameOf = path => path.split("/").at(-1);
const resourceLiteral = path => encodeURIComponent(path.replaceAll("'", "''")).replaceAll("'", "%27");

export function sharePoint(origin, token, fetcher = fetch) {
  async function get(url, apiPrefix, binary = false, versioned = false) {
    if (url.origin !== origin || url.username || url.password || !url.pathname.startsWith(apiPrefix)) {
      throw new Error("SharePoint returned a link outside the requested API.");
    }
    const response = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: binary ? "application/octet-stream" : "application/json;odata=nometadata" },
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
    }).catch(() => { throw new Error("The SharePoint request failed or timed out."); });
    if (!response.ok) {
      await response.body?.cancel();
      const hint = {
        401: "Refresh the SharePoint access token and retry.",
        403: "Check SharePoint read consent and your access to this site.",
        404: "Check the site and folder paths.",
        429: "Wait briefly and retry.",
      }[response.status] ?? "Try again.";
      throw new Error(`SharePoint returned HTTP ${response.status}. ${hint}`);
    }
    if (binary) {
      const bytes = await sectionBytes(response.body);
      return versioned ? { bytes, eTag: response.headers.get("etag") } : bytes;
    }
    return response.json().catch(() => { throw new Error("SharePoint did not return JSON."); });
  }

  async function search() {
    const found = new Map();
    const prefix = "/_api/search/";
    let start = 0;
    let truncated = false;
    for (let page = 0; page < 50; page++) {
      const url = new URL(prefix + "query", origin);
      url.search = new URLSearchParams({
        querytext: `'Path:"${origin}/sites/" AND (FileExtension:one OR FileExtension:onetoc2 OR ContentClass:STS_OneNotePart)'`,
        selectproperties: "'Path,SPWebUrl'",
        trimduplicates: "false",
        rowlimit: "200",
        startrow: String(start),
      }).toString();
      const response = await get(url, prefix);
      const result = response.PrimaryQueryResult?.RelevantResults;
      if (!Array.isArray(result?.Table?.Rows)) throw new Error("SharePoint returned an unexpected search response.");
      const rows = result.Table.Rows;
      for (const row of rows) {
        const cells = Object.fromEntries((row.Cells ?? []).map(({ Key, Value }) => [Key, Value]));
        try {
          const fileUrl = new URL(cells.Path);
          const webUrl = new URL(cells.SPWebUrl);
          if (fileUrl.origin !== origin || webUrl.origin !== origin) continue;
          const path = relativePath(decodeURIComponent(fileUrl.pathname));
          const site = relativePath(decodeURIComponent(webUrl.pathname).replace(/\/$/, ""));
          if (!path.startsWith(site + "/") || !isOneNote.test(path)) continue;
          found.set(path, { name: nameOf(path), path, site, kind: path.toLowerCase().endsWith(".onetoc2") ? "Notebook index" : "Section", href: origin + encodePath(path) });
        } catch {
          // Search can return unrelated or malformed records.
        }
      }
      start += rows.length;
      truncated = rows.length > 0 && start < Number(result.TotalRows ?? start + 1);
      if (!truncated) break;
    }
    return { entries: [...found.values()], truncated };
  }

  async function folder(site, path) {
    site = relativePath(site.replace(/\/$/, ""));
    path = relativePath(path.replace(/\/$/, ""));
    if (path !== site && !path.startsWith(site + "/")) throw new Error("The folder must be inside the selected site.");
    const prefix = encodePath(site) + "/_api/";
    const literal = resourceLiteral(path);
    const branches = await Promise.allSettled(["Folders", "Files"].map(async collection => {
      let url = new URL(`${prefix}web/GetFolderByServerRelativePath(decodedUrl='${literal}')/${collection}`, origin);
      const visited = new Set();
      const entries = [];
      while (url && visited.size < 100) {
        if (visited.has(url.href)) throw new Error("SharePoint repeated a folder page.");
        visited.add(url.href);
        const data = await get(url, prefix);
        const values = data.value ?? data.d?.results;
        if (!Array.isArray(values)) throw new Error("SharePoint returned an unexpected folder response.");
        for (const item of values) {
          const name = item.Name;
          if (typeof name !== "string" || !name || /[/\\]/.test(name) ||
              name === "." || name === ".." || item.ServerRelativeUrl !== `${path}/${name}`) continue;
          const kind = collection === "Folders" ? "Folder" :
            /\.onetoc2$/i.test(name) ? "Notebook index" : /\.one$/i.test(name) ? "Section" : "File";
          entries.push({ name, path: item.ServerRelativeUrl, site, kind, href: origin + encodePath(item.ServerRelativeUrl) });
        }
        const next = data["@odata.nextLink"] ?? data["odata.nextLink"] ?? data.d?.__next;
        url = next ? new URL(next, url) : null;
      }
      return { entries, truncated: Boolean(url) };
    }));
    if (branches.every(result => result.status === "rejected")) throw branches[0].reason;
    return {
      entries: branches.flatMap(result => result.status === "fulfilled" ? result.value.entries : []),
      truncated: branches.some(result => result.status === "fulfilled" && result.value.truncated),
      warning: branches.filter(result => result.status === "rejected").map(result => result.reason.message).join(" "),
    };
  }

  function fileEndpoint(site, path) {
    site = relativePath(site);
    path = relativePath(path);
    if (!path.startsWith(site + "/") || !/\.one$/i.test(path)) {
      throw new Error("Choose a .one section file inside the selected site.");
    }

    const prefix = encodePath(site) + "/_api/";
    return { prefix, resource: prefix + `web/GetFileByServerRelativePath(decodedUrl='${resourceLiteral(path)}')/` };
  }

  async function permissions(site, path) {
    const { prefix, resource } = fileEndpoint(site, path);
    const url = new URL(resource + "ListItemAllFields", origin);
    url.searchParams.set("$select", "EffectiveBasePermissions,HasUniqueRoleAssignments");
    const data = await get(url, prefix);
    const item = data.d ?? data;
    const mask = item.EffectiveBasePermissions?.Low;
    if (!["string", "number"].includes(typeof mask) || !/^\d+$/.test(String(mask)) ||
        Number(mask) > 0xffffffff) {
      throw new Error("SharePoint did not return this file’s effective permissions.");
    }
    return {
      // SharePoint numbers the EditListItems bit from 1.
      canEdit: Boolean(Number(mask) & (1 << (3 - 1))),
      hasUniqueRoleAssignments: typeof item.HasUniqueRoleAssignments === "boolean" ?
        item.HasUniqueRoleAssignments : null,
    };
  }

  async function downloadSection(site, path, versioned = false) {
    const { prefix, resource } = fileEndpoint(site, path);
    return get(new URL(resource + "$value", origin), prefix, true, versioned);
  }

  async function sectionWebUrl(site, path, pageLinkId, pageTitle) {
    const { prefix, resource } = fileEndpoint(site, path);
    const metadata = new URL(resource.slice(0, -1), origin);
    metadata.searchParams.set("$select", "UniqueId");
    const data = await get(metadata, prefix);
    const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    const fileId = (data.d ?? data).UniqueId;
    if (!guid.test(fileId ?? "") || !guid.test(pageLinkId ?? "")) {
      throw new Error("SharePoint did not provide a valid link for the uploaded page.");
    }
    const url = new URL(encodePath(site) + "/_layouts/15/Doc.aspx", origin);
    const title = pageTitle?.replace(/[|()]/g, "") || "Untitled Page";
    url.search = new URLSearchParams({
      sourcedoc: `{${fileId}}`, action: "edit", wd: `target(${title}|${pageLinkId}/)`,
      wdorigin: "NavigationUrl",
    }).toString();
    return url.href;
  }

  return { search, folder, permissions, downloadSection, sectionWebUrl };
}

export function asTree(entries) {
  const tree = new Map(entries.map(entry => [entry.path, entry]));
  for (const entry of entries) {
    for (let path = parent(entry.path); path.length >= entry.site.length && path.startsWith(entry.site); path = parent(path)) {
      const kind = path === entry.site ? "Site" :
        entry.kind === "Notebook index" && path === parent(entry.path) ? "Notebook" : "Folder";
      if (!tree.has(path) || kind === "Notebook") {
        tree.set(path, { path, name: nameOf(path), kind, site: entry.site });
      }
    }
  }
  return [...tree.values()];
}
