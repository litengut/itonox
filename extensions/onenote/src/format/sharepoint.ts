import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

/** HTTP error returned by SharePoint REST, preserving the numeric status code. */
export class SharePointHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SharePointHttpError";
  }
}

export function isAccessDeniedError(error: unknown): boolean {
  return (
    error instanceof SharePointHttpError &&
    (error.status === 401 || error.status === 403)
  );
}

/** The part of `fetch` the client uses, so a test double needs no `preconnect` etc. */
export type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type SharePointAuthConfig = {
  clientId: string;
  tenant: string;
  sharePointOrigin: string;
};

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};

export type DiscoveredNotebook = {
  id: string;
  name: string;
  siteUrl: string;
  folder: string;
};

export type DiscoveredSection = {
  id: string;
  name: string;
  path: string;
  siteUrl: string;
  groupPath: string[];
  eTag?: string;
};

export type SectionDownload =
  | { status: "unchanged"; eTag: string }
  | { status: "downloaded"; bytes: Uint8Array; eTag: string };

export type SectionTarget = {
  siteUrl: string;
  folder: string;
  name: string;
};

const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024;
const MAX_COPY_BYTES = 32 * 1024 * 1024;
const INVALID_PATH = /[\\\u0000-\u001f\u007f]/;
const REQUEST_OPTS: RequestInit = { credentials: "omit", redirect: "error" };

export function normalizeSharePointOrigin(input: string): string {
  try {
    const url = new URL(input.trim());
    if (
      url.protocol === "https:" &&
      /^[a-z\d-]+\.sharepoint\.com$/i.test(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    ) {
      return url.origin;
    }
  } catch {
    // fall through
  }
  throw new Error(
    "Enter a SharePoint tenant origin such as https://school.sharepoint.com.",
  );
}

function httpsUrl(input: string, base?: URL): URL {
  const url = new URL(input, base);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Only HTTPS URLs without credentials are allowed.");
  }
  return url;
}

function spLiteral(decodedPath: string): string {
  return encodeURIComponent(decodedPath.replaceAll("'", "''")).replaceAll(
    "'",
    "%27",
  );
}

function discard(response: Response) {
  void response.body?.cancel().catch(() => {});
}

/**
 * Explain a fetch rejection. Node reports every network failure as
 * "TypeError: fetch failed" and keeps the reason (ECONNRESET, ENOTFOUND,
 * a redirect, a TLS error, ...) on `cause`, which Electron IPC drops.
 */
export function describeFetchError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.name === "TimeoutError") return "timed out";
  if (error.name === "AbortError") return "cancelled";
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth++) {
    if (!(current instanceof Error)) {
      parts.push(String(current));
      break;
    }
    const code = (current as { code?: unknown }).code;
    const text =
      typeof code === "string" && !current.message.includes(code)
        ? `${code}: ${current.message}`
        : current.message;
    if (text && !parts.includes(text)) parts.push(text);
    current = (current as { cause?: unknown }).cause;
  }
  return parts.join(" ← ") || error.name;
}

/** Host and path of a request, without its query string. */
function describeTarget(url: string): string {
  try {
    const parsed = new URL(url);
    const path = decodeURIComponent(parsed.pathname);
    return parsed.host + (path.length > 160 ? `${path.slice(0, 157)}…` : path);
  } catch {
    return "(invalid URL)";
  }
}

/**
 * Run one HTTP request; on a network failure, log it in full and throw an
 * error that names the step, the target and the underlying cause.
 */
async function request(
  send: Fetch,
  step: string,
  url: string,
  init: RequestInit,
): Promise<Response> {
  const started = Date.now();
  try {
    return await send(url, init);
  } catch (error) {
    const elapsed = Date.now() - started;
    const target = `${init.method ?? "GET"} ${describeTarget(url)}`;
    const detail = describeFetchError(error);
    console.error(
      `[onenote] ${step} failed after ${elapsed} ms (${target}): ${detail}`,
      error,
    );
    throw new Error(`${step} failed: ${detail} (${target}, after ${elapsed} ms)`, {
      cause: error,
    });
  }
}

async function readBytes(response: Response, limit: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    discard(response);
    throw new Error("SharePoint response exceeded the size limit.");
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > limit) {
      throw new Error("SharePoint response exceeded the size limit.");
    }
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error("SharePoint response exceeded the size limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Device-code OAuth2 for SharePoint REST (AllSites.Read / AllSites.Write, no Graph admin consent). */
export class SharePointAuth {
  private readonly oauthBase: string;
  private readonly scope: string;
  readonly origin: string;

  constructor(
    private readonly config: SharePointAuthConfig,
    readonly resource: "read" | "write" = "read",
    private readonly send: Fetch = fetch,
  ) {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(config.clientId)) {
      throw new Error("Enter a valid Microsoft Entra Application (client) ID.");
    }
    if (!/^[a-z0-9][a-z0-9.-]*$/i.test(config.tenant)) {
      throw new Error("Enter a valid Microsoft tenant ID or domain.");
    }
    this.origin = normalizeSharePointOrigin(config.sharePointOrigin);
    this.scope = `${this.origin}/${
      resource === "write" ? "AllSites.Write" : "AllSites.Read"
    } offline_access`;
    this.oauthBase = `https://login.microsoftonline.com/${config.tenant}/oauth2/v2.0/`;
  }

  private async post(
    endpoint: string,
    fields: Record<string, string>,
    signal?: AbortSignal,
  ) {
    const timeout = AbortSignal.timeout(30_000);
    const response = await request(this.send, `Microsoft sign-in (${endpoint})`, this.oauthBase + endpoint, {
      ...REQUEST_OPTS,
      method: "POST",
      body: new URLSearchParams({ client_id: this.config.clientId, ...fields }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = z.record(z.string(), z.unknown()).parse(await response.json());
    if (!response.ok && typeof data.error !== "string") {
      throw new Error(`Microsoft sign-in failed (HTTP ${response.status}).`);
    }
    return data;
  }

  private toSession(
    data: Record<string, unknown>,
    fallbackRefresh?: string,
  ): AuthSession {
    const refresh = data.refresh_token ?? fallbackRefresh;
    if (
      typeof data.access_token !== "string" ||
      typeof refresh !== "string" ||
      typeof data.expires_in !== "number" ||
      data.expires_in <= 0
    ) {
      throw new Error(
        "Microsoft did not return a renewable session. Check public client settings.",
      );
    }
    return {
      accessToken: data.access_token,
      refreshToken: refresh,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
  }

  async signIn(
    onCode: (code: string, verificationUri: string) => void,
    signal: AbortSignal,
  ): Promise<AuthSession> {
    const device = await this.post("devicecode", { scope: this.scope }, signal);
    const { device_code, user_code, expires_in, verification_uri } = device;
    if (
      typeof device_code !== "string" ||
      typeof user_code !== "string" ||
      typeof expires_in !== "number" ||
      expires_in <= 0
    ) {
      throw new Error("Microsoft could not start device sign-in.");
    }
    onCode(
      user_code,
      typeof verification_uri === "string"
        ? verification_uri
        : "https://microsoft.com/devicelogin",
    );
    const expires = Date.now() + expires_in * 1000;
    let interval =
      typeof device.interval === "number" ? Math.max(1, device.interval) : 5;
    while (Date.now() < expires) {
      await delay(Math.min(interval * 1000, expires - Date.now()), undefined, {
        signal,
      });
      if (Date.now() >= expires) break;
      const result = await this.post(
        "token",
        {
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code,
        },
        signal,
      );
      if (result.error === "authorization_pending") continue;
      if (result.error === "slow_down") {
        interval += 5;
        continue;
      }
      if (result.error === "expired_token") break;
      if (result.error === "authorization_declined") {
        throw new Error("Microsoft sign-in was declined.");
      }
      if (result.error) {
        throw new Error(`Microsoft sign-in failed (${String(result.error)}).`);
      }
      return this.toSession(result);
    }
    throw new Error("The Microsoft sign-in code expired.");
  }

  async renew(current: AuthSession): Promise<AuthSession> {
    if (current.expiresAt > Date.now() + 60_000) return current;
    const result = await this.post("token", {
      grant_type: "refresh_token",
      refresh_token: current.refreshToken,
      scope: this.scope,
    });
    if (result.error) {
      throw new Error("Microsoft session expired. Sign in to OneNote again.");
    }
    return this.toSession(result, current.refreshToken);
  }
}

/** Unified SharePoint REST client for notebook discovery, ETag-cached downloads, and verified uploads. */
export class SharePointClient {
  private readonly tenantOrigin: string;

  constructor(
    sharePointOrigin: string,
    private readonly getToken: (resource: "read" | "write") => Promise<string>,
    private readonly send: Fetch = fetch,
  ) {
    this.tenantOrigin = normalizeSharePointOrigin(sharePointOrigin);
  }

  private assertSite(siteUrl: string): URL {
    const site = httpsUrl(siteUrl);
    if (site.origin !== this.tenantOrigin || site.search || site.port) {
      throw new Error("SharePoint site URL does not match configured tenant.");
    }
    return site;
  }

  private apiUrl(
    siteUrl: string,
    kind: "File" | "Folder",
    decodedPath: string,
    operation: string,
  ): URL {
    const site = this.assertSite(siteUrl);
    const base = site.href.replace(/\/$/, "");
    return new URL(
      `${base}/_api/web/Get${kind}ByServerRelativePath(decodedUrl='${spLiteral(
        decodedPath,
      )}')/${operation}`,
    );
  }

  private async get(
    url: URL,
    accept: string,
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    if (url.origin !== this.tenantOrigin || !url.pathname.includes("/_api/")) {
      throw new Error("SharePoint URL points outside the tenant API.");
    }
    const response = await request(this.send, "SharePoint request", url.href, {
      ...REQUEST_OPTS,
      method: "GET",
      signal: AbortSignal.timeout(45_000),
      headers: {
        Authorization: `Bearer ${await this.getToken("read")}`,
        Accept: accept,
        ...extraHeaders,
      },
    });
    if (response.status === 304) return response;
    if (!response.ok || response.status === 206) {
      discard(response);
      console.error(
        `[onenote] SharePoint request returned HTTP ${response.status} (GET ${describeTarget(url.href)})`,
      );
      throw new SharePointHttpError(
        response.status,
        `SharePoint request failed (HTTP ${response.status}, GET ${describeTarget(url.href)}).`,
      );
    }
    return response;
  }

  private async listCollection(
    siteUrl: string,
    folder: string,
    kind: "Folders" | "Files",
  ): Promise<Array<{ Name: string; ServerRelativeUrl: string; ETag?: string }>> {
    let url = this.apiUrl(siteUrl, "Folder", folder, kind);
    const seen = new Set<string>();
    const entries: Array<{
      Name: string;
      ServerRelativeUrl: string;
      ETag?: string;
    }> = [];
    for (;;) {
      if (seen.has(url.href) || seen.size >= 100) {
        throw new Error("SharePoint listing exceeded pagination limit.");
      }
      seen.add(url.href);
      const response = await this.get(url, "application/json;odata=nometadata");
      const data = JSON.parse(
        new TextDecoder().decode(await readBytes(response, 4 * 1024 * 1024)),
      );
      const values = data.value ?? data.d?.results;
      if (!Array.isArray(values)) {
        throw new Error("Unexpected SharePoint collection response.");
      }
      for (const item of values) {
        if (
          typeof item?.Name !== "string" ||
          !item.Name ||
          /[\/\\]/.test(item.Name) ||
          item.ServerRelativeUrl !== `${folder}/${item.Name}`
        ) {
          continue;
        }
        entries.push({
          Name: item.Name,
          ServerRelativeUrl: item.ServerRelativeUrl,
          ETag: typeof item.ETag === "string" ? item.ETag : undefined,
        });
      }
      const next =
        data["@odata.nextLink"] ?? data["odata.nextLink"] ?? data.d?.__next;
      if (!next) return entries;
      url = httpsUrl(next, url);
    }
  }

  /** Discover OneNote notebooks across accessible SharePoint sites using search + .onetoc2 confirmation. */
  async discoverNotebooks(
    signal?: AbortSignal,
  ): Promise<{ notebooks: DiscoveredNotebook[]; errors: string[] }> {
    const candidates = new Map<string, Set<string>>();
    for (let start = 0; start <= 10_000; ) {
      signal?.throwIfAborted();
      const url = new URL("/_api/search/query", this.tenantOrigin);
      url.search = new URLSearchParams({
        querytext:
          "'FileExtension:one OR ContentClass:STS_OneNotePart OR FileExtension:onetoc2'",
        selectproperties: "'Path,SPWebUrl'",
        trimduplicates: "false",
        rowlimit: "200",
        startrow: String(start),
      }).toString();
      const response = await this.get(url, "application/json;odata=nometadata");
      const result = JSON.parse(
        new TextDecoder().decode(await readBytes(response, 8 * 1024 * 1024)),
      ).PrimaryQueryResult?.RelevantResults;
      const rows = result?.Table?.Rows;
      if (!Array.isArray(rows)) break;
      for (const row of rows) {
        const path = row.Cells?.find(
          (c: { Key: string }) => c.Key === "Path",
        )?.Value;
        const site = row.Cells?.find(
          (c: { Key: string }) => c.Key === "SPWebUrl",
        )?.Value;
        if (typeof path !== "string" || typeof site !== "string") continue;
        const fileUrl = httpsUrl(path);
        const siteUrl = httpsUrl(site);
        if (
          fileUrl.origin !== this.tenantOrigin ||
          siteUrl.origin !== this.tenantOrigin ||
          siteUrl.search
        ) {
          continue;
        }
        const parts = decodeURIComponent(fileUrl.pathname).split("/");
        if (
          !/\.(?:one|onetoc2)$/i.test(parts.pop() ?? "") ||
          parts.some((p) =>
            ["..", ".", "onenote_recyclebin"].includes(p.toLowerCase()),
          )
        ) {
          continue;
        }
        const base =
          decodeURIComponent(siteUrl.pathname).replace(/\/$/, "") + "/";
        const siteKey = siteUrl.href.replace(/\/$/, "");
        const folders = candidates.get(siteKey) ?? new Set<string>();
        while (parts.join("/").startsWith(base)) {
          folders.add(parts.join("/"));
          parts.pop();
        }
        if (folders.size) candidates.set(siteKey, folders);
      }
      start += rows.length;
      if (!rows.length || start >= result.TotalRows) break;
    }

    const notebooks: DiscoveredNotebook[] = [];
    const errors: string[] = [];
    const sites = [...candidates];
    for (let i = 0; i < sites.length; i += 6) {
      signal?.throwIfAborted();
      await Promise.all(
        sites.slice(i, i + 6).map(async ([siteUrl, folders]) => {
          const confirmed: string[] = [];
          for (const folder of [...folders].sort(
            (a, b) => a.length - b.length || a.localeCompare(b),
          )) {
            if (signal?.aborted) return;
            if (confirmed.some((root) => folder.startsWith(root + "/"))) continue;
            try {
              const files = await this.listCollection(siteUrl, folder, "Files");
              if (files.some((f) => /\.onetoc2$/i.test(f.Name))) {
                confirmed.push(folder);
                notebooks.push({
                  id: folder,
                  name: folder.slice(folder.lastIndexOf("/") + 1),
                  siteUrl,
                  folder,
                });
              }
            } catch (error) {
              errors.push(
                `${folder}: ${
                  error instanceof Error ? error.message : String(error)
                }`,
              );
            }
          }
        }),
      );
    }
    notebooks.sort((a, b) => a.name.localeCompare(b.name));
    return { notebooks, errors };
  }

  /** Recursively list all .one sections inside a confirmed notebook folder. */
  async listSections(
    notebook: Pick<DiscoveredNotebook, "siteUrl" | "folder">,
    signal?: AbortSignal,
  ): Promise<DiscoveredSection[]> {
    const sections: DiscoveredSection[] = [];
    const walk = async (folder: string, groupPath: string[], depth: number) => {
      if (depth > 8) return;
      signal?.throwIfAborted();
      const [folders, files] = await Promise.all([
        this.listCollection(notebook.siteUrl, folder, "Folders"),
        this.listCollection(notebook.siteUrl, folder, "Files"),
      ]);
      for (const file of files) {
        if (!/\.one$/i.test(file.Name)) continue;
        sections.push({
          id: file.ServerRelativeUrl,
          name: file.Name.replace(/\.one$/i, ""),
          path: file.ServerRelativeUrl,
          siteUrl: notebook.siteUrl,
          groupPath,
          eTag: file.ETag,
        });
      }
      for (const sub of folders) {
        if (sub.Name.toLowerCase() === "onenote_recyclebin") continue;
        await walk(sub.ServerRelativeUrl, [...groupPath, sub.Name], depth + 1);
      }
    };
    await walk(notebook.folder, [], 0);
    return sections;
  }

  /** Download a .one section, skipping the body when the ETag matches. */
  async downloadSection(
    siteUrl: string,
    sectionPath: string,
    knownETag?: string,
  ): Promise<SectionDownload> {
    const response = await this.get(
      this.apiUrl(siteUrl, "File", sectionPath, "$value"),
      "application/octet-stream",
      knownETag ? { "If-None-Match": knownETag } : undefined,
    );
    if (response.status === 304) {
      discard(response);
      return { status: "unchanged", eTag: knownETag ?? "" };
    }
    const bytes = await readBytes(response, MAX_DOWNLOAD_BYTES);
    return {
      status: "downloaded",
      bytes,
      eTag: response.headers.get("etag") ?? "",
    };
  }

  /** Whether the signed-in user has SharePoint EditListItems permission on a .one section file. */
  async canEditSection(siteUrl: string, sectionPath: string): Promise<boolean> {
    const url = this.apiUrl(siteUrl, "File", sectionPath, "ListItemAllFields");
    url.searchParams.set("$select", "EffectiveBasePermissions");
    const response = await this.get(url, "application/json;odata=nometadata");
    const data = JSON.parse(
      new TextDecoder().decode(await readBytes(response, 1024 * 1024)),
    );
    const item = data.d ?? data;
    const mask = item?.EffectiveBasePermissions?.Low;
    if (
      !["string", "number"].includes(typeof mask) ||
      !/^\d+$/.test(String(mask)) ||
      Number(mask) > 0xffffffff
    ) {
      throw new Error(
        "SharePoint did not return this file's effective permissions.",
      );
    }
    // SharePoint numbers the EditListItems bit from 1 (bit 3 => 1 << 2).
    return Boolean(Number(mask) & (1 << (3 - 1)));
  }

  /**
   * Returns true when the user lacks edit access (or any access) to the `.one` file,
   * false when they can edit it, and undefined if the check failed transiently.
   */
  async isSectionReadOnly(
    siteUrl: string,
    sectionPath: string,
  ): Promise<boolean | undefined> {
    try {
      return !(await this.canEditSection(siteUrl, sectionPath));
    } catch (error) {
      if (isAccessDeniedError(error)) return true;
      console.warn(
        `[onenote] Could not check permissions for ${sectionPath}: ${describeFetchError(error)}`,
      );
      return undefined;
    }
  }

  private sectionEndpoints(target: SectionTarget) {
    const site = this.assertSite(target.siteUrl);
    const sitePath = decodeURIComponent(site.pathname).replace(/\/$/, "");
    const { folder, name } = target;
    if (
      !folder.startsWith(sitePath + "/") ||
      folder
        .slice(1)
        .split("/")
        .some((p) => !p || p === "." || p === "..") ||
      INVALID_PATH.test(folder) ||
      INVALID_PATH.test(name) ||
      /\//.test(name) ||
      !/^.+\.one$/i.test(name)
    ) {
      throw new Error(
        "Provide a decoded SharePoint folder path and a .one filename.",
      );
    }
    const api = site.href.replace(/\/$/, "") + "/_api/web/";
    const path = `${folder}/${name}`;
    return {
      path,
      upload: `${api}GetFolderByServerRelativePath(decodedUrl='${spLiteral(
        folder,
      )}')/Files/AddUsingPath(decodedUrl='${spLiteral(name)}',overwrite=true)`,
      read: `${api}GetFileByServerRelativePath(decodedUrl='${spLiteral(
        path,
      )}')/$value`,
    };
  }

  /** Overwrite a .one section in SharePoint and verify byte-for-byte. */
  async uploadSection(
    target: SectionTarget,
    bytes: Uint8Array,
    onUploaded?: () => void,
  ): Promise<{ path: string; byteLength: number; eTag: string }> {
    if (!bytes.length || bytes.length > MAX_COPY_BYTES) {
      throw new Error("Provide a nonempty .one section of at most 32 MiB.");
    }
    const endpoints = this.sectionEndpoints(target);
    const candidate = Uint8Array.from(bytes);
    const token = await this.getToken("write");
    const response = await request(this.send, "SharePoint upload", endpoints.upload, {
      ...REQUEST_OPTS,
      method: "POST",
      signal: AbortSignal.timeout(45_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/octet-stream",
      },
      body: candidate,
    }).catch((error: Error) => {
      throw new Error(
        `SharePoint did not confirm upload. Check the destination before retrying. ${error.message}`,
        { cause: error },
      );
    });
    discard(response);
    if (!response.ok || response.status === 202 || response.status === 206) {
      throw new SharePointHttpError(
        response.status,
        `SharePoint did not confirm upload (HTTP ${response.status}).`,
      );
    }
    onUploaded?.();
    return this.verifyUpload(target, candidate, token);
  }

  /** Verify an uploaded SharePoint .one file byte-for-byte without writing again. */
  async verifyUpload(
    target: SectionTarget,
    bytes: Uint8Array,
    existingToken?: string,
  ): Promise<{ path: string; byteLength: number; eTag: string }> {
    const endpoints = this.sectionEndpoints(target);
    const token = existingToken ?? (await this.getToken("write"));
    let response: Response | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      response = await request(this.send, "SharePoint upload verification", endpoints.read, {
        ...REQUEST_OPTS,
        method: "GET",
        signal: AbortSignal.timeout(45_000),
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/octet-stream",
        },
      });
      if (
        response.status === 200 ||
        ![404, 423, 429, 500, 502, 503, 504].includes(response.status) ||
        attempt === 2
      ) {
        break;
      }
      discard(response);
      await delay((attempt + 1) * 1500);
    }
    if (!response || response.status !== 200 || response.headers.has("content-range")) {
      const status = response?.status ?? "unknown";
      if (response) discard(response);
      throw new Error(
        `SharePoint section could not be verified byte for byte (HTTP ${status}).`,
      );
    }
    const downloaded = await readBytes(response, bytes.length);
    if (
      downloaded.length !== bytes.length ||
      !downloaded.every((byte, i) => byte === bytes[i])
    ) {
      throw new Error("SharePoint readback differed from uploaded bytes.");
    }
    return {
      path: endpoints.path,
      byteLength: bytes.length,
      eTag: response.headers.get("etag") ?? "",
    };
  }
}
