import { tenantOrigin, encodePath } from "./sharepoint.mjs";

const graph = "https://graph.microsoft.com/v1.0";

async function send(fetcher, url, init, service) {
  const response = await fetcher(url, {
    ...init, redirect: "error", signal: AbortSignal.timeout(45_000),
  }).catch(() => { throw new Error(`${service} did not confirm the upload. Check the destination before retrying.`); });
  if (!response.ok) {
    await response.body?.cancel();
    const hint = response.status === 401 || response.status === 403 ?
      " Check that your delegated token and account have write access." :
      response.status === 412 ? " The source section changed. Stage it again before overwriting." :
      response.status === 409 ? " A copy with this name already exists. Check the destination." : "";
    throw new Error(`${service} returned HTTP ${response.status}.${hint}`);
  }
  return response;
}

export async function publishRevisionCopy(target, bytes, token, fetcher = fetch, overwrite = false) {
  const bearer = { Authorization: `Bearer ${token}` };
  if (overwrite) {
    const tag = target.eTag;
    if (typeof tag !== "string" || !tag || /[\r\n*]/.test(tag) || tag.length > 512) {
      throw new Error("The cloud service did not provide a usable source version. Upload a test copy instead.");
    }
    bearer["If-Match"] = /^(?:W\/)?"[^"\r\n]+"$/.test(tag) ? tag :
      /^[^"\s]+$/.test(tag) ? `"${tag}"` : "";
    if (!bearer["If-Match"]) throw new Error("The source version returned by the service is invalid.");
  }
  if (target.source === "drive") {
    const parent = target.parent === "root" ? "root" : `items/${encodeURIComponent(target.parent)}`;
    const drive = `/drives/${encodeURIComponent(target.driveId)}`;
    const path = overwrite ? `${drive}/items/${encodeURIComponent(target.itemId)}/createUploadSession` :
      `${drive}/${parent}:/${encodeURIComponent(target.name)}:/createUploadSession`;
    const session = await send(fetcher, graph + path, {
      method: "POST",
      headers: { ...bearer, "Content-Type": "application/json" },
      body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": overwrite ? "replace" : "fail" } }),
    }, "OneDrive");
    const { uploadUrl } = await session.json();
    const url = new URL(uploadUrl);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("OneDrive returned an invalid upload URL.");
    const result = await send(fetcher, url, {
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(bytes.length),
        "Content-Range": `bytes 0-${bytes.length - 1}/${bytes.length}`,
      },
      body: bytes,
    }, "OneDrive");
    if (result.status !== 201 && result.status !== 200) {
      await result.body?.cancel();
      throw new Error("OneDrive did not confirm that the copy was created. Check the destination before retrying.");
    }
    await result.body?.cancel();
    return;
  }

  const origin = tenantOrigin(target.origin);
  const literal = path => encodeURIComponent(path.replaceAll("'", "''")).replaceAll("'", "%27");
  const api = origin + encodePath(target.site) + "/_api/web/";
  const url = overwrite ? api + `GetFileByServerRelativePath(decodedUrl='${literal(target.path)}')/$value` :
    api + `GetFolderByServerRelativePath(decodedUrl='${literal(target.folder)}')/Files/AddUsingPath(decodedUrl='${literal(target.name)}',overwrite=false)`;
  const result = await send(fetcher, url, {
    method: "POST",
    headers: { ...bearer, "Content-Type": "application/octet-stream", ...(overwrite ? { "X-HTTP-Method": "PUT" } : {}) },
    body: bytes,
  }, "SharePoint");
  await result.body?.cancel();
}
