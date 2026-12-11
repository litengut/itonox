import fs from "node:fs/promises";
import path from "node:path";
import { app, clipboard, safeStorage, shell, type IpcMain } from "electron";
import { oneNoteOpenUrls, type OneNoteOpenTarget } from "./links";
import { logger } from "../logger";
import { formatError } from "../src/app/logFormat";
import {
  describeFetchError,
  normalizeSharePointOrigin,
  SharePointAuth,
  SharePointClient,
  type AuthSession,
} from "../../../packages/itonox-onenote/src/sharepoint";
import {
  pageFingerprint,
  readSection,
} from "../../../packages/itonox-onenote/src/read-section";
import {
  createPageWithOfficeImo,
  deletePageWithOfficeImo,
  mutatePageWithOfficeImo,
} from "../../../packages/itonox-onenote/src/writer/index";
import type {
  OneNoteConfig,
  OneNoteCreatePageRequest,
  OneNoteCreatePageResult,
  OneNoteDeletePageRequest,
  OneNoteDeletePageResult,
  OneNoteNotebook,
  OneNotePushRequest,
  OneNotePushResult,
  OneNoteSignInStatus,
  OneNoteState,
  SectionDownloadResult,
  SectionListResult,
  SyncSectionMeta,
} from "./types";

type CacheData = {
  config: OneNoteConfig;
  notebooks: OneNoteNotebook[];
  selectedNotebookIds: string[];
  sectionETags: Record<string, string>;
  /**
   * Bumped when stored eTags can no longer be trusted. Version 2: uploads
   * stopped recording eTags, which hid OneNote edits from the next pull.
   */
  eTagsVersion?: number;
  lastSyncedAt?: number;
};

const ETAGS_VERSION = 2;

type AuthStore = {
  read?: AuthSession;
  write?: AuthSession;
};

const EMPTY_CACHE: CacheData = {
  config: { clientId: "", tenant: "", sharePointOrigin: "" },
  notebooks: [],
  selectedNotebookIds: [],
  sectionETags: {},
  eTagsVersion: ETAGS_VERSION,
};

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeAtomic(file: string, content: string) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, content, { mode: 0o600 });
  await fs.rename(tmp, file);
}

export function createOneNoteService(userData: string) {
  const cachePath = path.join(userData, "onenote-cache.json");
  const authPath = path.join(userData, "onenote-auth.json");

  let cache: CacheData | null = null;
  let sessions: AuthStore | null = null;
  let signInAbort: AbortController | null = null;

  async function loadCache(): Promise<CacheData> {
    if (cache) return cache;
    const raw = await readJson<Partial<CacheData>>(cachePath);
    cache = {
      config: {
        clientId: typeof raw?.config?.clientId === "string" ? raw.config.clientId : "",
        tenant: typeof raw?.config?.tenant === "string" ? raw.config.tenant : "",
        sharePointOrigin:
          typeof raw?.config?.sharePointOrigin === "string"
            ? raw.config.sharePointOrigin
            : "",
      },
      notebooks: Array.isArray(raw?.notebooks) ? raw.notebooks : [],
      selectedNotebookIds: Array.isArray(raw?.selectedNotebookIds)
        ? raw.selectedNotebookIds
        : [],
      // eTags from an older version may mark sections as pulled when they
      // hold OneNote edits that were never imported: drop them once, so the
      // next sync downloads every section again.
      sectionETags:
        raw?.eTagsVersion === ETAGS_VERSION &&
        raw.sectionETags &&
        typeof raw.sectionETags === "object"
          ? raw.sectionETags
          : {},
      eTagsVersion: ETAGS_VERSION,
      lastSyncedAt:
        typeof raw?.lastSyncedAt === "number" ? raw.lastSyncedAt : undefined,
    };
    return cache;
  }

  async function saveCache(next: CacheData) {
    cache = next;
    await writeAtomic(cachePath, JSON.stringify(next, null, 2) + "\n");
  }

  async function loadAuth(): Promise<AuthStore> {
    if (sessions) return sessions;
    sessions = {};
    if (!safeStorage.isEncryptionAvailable()) return sessions;
    const raw = await readJson<{ encrypted?: string }>(authPath);
    if (typeof raw?.encrypted !== "string") return sessions;
    try {
      const json = safeStorage.decryptString(Buffer.from(raw.encrypted, "base64"));
      const parsed = JSON.parse(json) as AuthStore;
      sessions = { read: parsed.read, write: parsed.write };
    } catch {
      sessions = {};
    }
    return sessions;
  }

  async function saveAuth(next: AuthStore) {
    sessions = next;
    if (!safeStorage.isEncryptionAvailable()) return;
    if (!next.read && !next.write) {
      await fs.rm(authPath, { force: true });
      return;
    }
    const encrypted = safeStorage
      .encryptString(JSON.stringify(next))
      .toString("base64");
    await writeAtomic(authPath, JSON.stringify({ encrypted }) + "\n");
  }

  async function getState(): Promise<OneNoteState> {
    const [c, a] = await Promise.all([loadCache(), loadAuth()]);
    return {
      config: c.config,
      notebooks: c.notebooks,
      selectedNotebookIds: c.selectedNotebookIds,
      lastSyncedAt: c.lastSyncedAt,
      signedInRead: !!(a.read || a.write),
      signedInWrite: !!a.write,
      storageEncrypted: safeStorage.isEncryptionAvailable(),
    };
  }

  function makeAuth(config: OneNoteConfig, resource: "read" | "write") {
    return new SharePointAuth(
      {
        clientId: config.clientId.trim(),
        tenant: config.tenant.trim(),
        sharePointOrigin: config.sharePointOrigin.trim(),
      },
      resource,
    );
  }

  async function getClient(): Promise<SharePointClient> {
    const c = await loadCache();
    if (!c.config.sharePointOrigin) {
      throw new Error("Configure the SharePoint site origin first.");
    }
    return new SharePointClient(c.config.sharePointOrigin, async (resource) => {
      const auth = await loadAuth();
      // A write session also grants read access, so reads fall back to it.
      const key = resource === "read" && !auth.read ? "write" : resource;
      const current = auth[key];
      if (!current) {
        throw new Error(
          resource === "write"
            ? "Connect SharePoint write permission before publishing a copy."
            : "Sign in to SharePoint before syncing OneNote.",
        );
      }
      const renewed = await makeAuth(c.config, key).renew(current);
      if (renewed !== current) {
        await saveAuth({ ...auth, [key]: renewed });
      }
      return renewed.accessToken;
    });
  }

  async function saveConfig(next: OneNoteConfig): Promise<OneNoteState> {
    const normalized: OneNoteConfig = {
      clientId: next.clientId.trim(),
      tenant: next.tenant.trim(),
      sharePointOrigin: next.sharePointOrigin.trim()
        ? normalizeSharePointOrigin(next.sharePointOrigin)
        : "",
    };
    const current = await loadCache();
    const originChanged =
      current.config.sharePointOrigin !== normalized.sharePointOrigin ||
      current.config.clientId !== normalized.clientId ||
      current.config.tenant !== normalized.tenant;
    await saveCache(
      originChanged
        ? { ...EMPTY_CACHE, config: normalized }
        : { ...current, config: normalized },
    );
    if (originChanged) await saveAuth({});
    return getState();
  }

  async function signIn(
    resource: "read" | "write",
    onCode: (status: OneNoteSignInStatus) => void,
  ): Promise<OneNoteState> {
    signInAbort?.abort();
    const controller = new AbortController();
    signInAbort = controller;
    try {
      const c = await loadCache();
      const auth = makeAuth(c.config, resource);
      const session = await auth.signIn((code, verificationUri) => {
        onCode({ resource, code, verificationUri });
        // Copy the code first so it is ready to paste when the page opens.
        clipboard.writeText(code);
        void shell.openExternal(verificationUri);
      }, controller.signal);
      const store = await loadAuth();
      await saveAuth({ ...store, [resource]: session });
      return getState();
    } finally {
      if (signInAbort === controller) signInAbort = null;
    }
  }

  function cancelSignIn() {
    signInAbort?.abort();
    signInAbort = null;
  }

  async function signOut(): Promise<OneNoteState> {
    cancelSignIn();
    await saveAuth({});
    return getState();
  }

  async function discoverNotebooks(): Promise<{
    state: OneNoteState;
    errors: string[];
  }> {
    const client = await getClient();
    const { notebooks, errors } = await client.discoverNotebooks();
    const current = await loadCache();
    const knownIds = new Set(notebooks.map((nb) => nb.id));
    await saveCache({
      ...current,
      notebooks,
      selectedNotebookIds: current.selectedNotebookIds.filter((id) =>
        knownIds.has(id),
      ),
    });
    return { state: await getState(), errors };
  }

  async function selectNotebooks(ids: string[]): Promise<OneNoteState> {
    const current = await loadCache();
    const known = new Set(current.notebooks.map((nb) => nb.id));
    await saveCache({
      ...current,
      selectedNotebookIds: [...new Set(ids)].filter((id) => known.has(id)),
    });
    return getState();
  }

  async function listSyncSections(): Promise<SectionListResult> {
    const current = await loadCache();
    const selected = current.notebooks.filter((nb) =>
      current.selectedNotebookIds.includes(nb.id),
    );
    if (!selected.length) {
      throw new Error("Select at least one notebook to sync.");
    }
    const client = await getClient();
    const sections: SyncSectionMeta[] = [];
    const errors: string[] = [];

    for (const nb of selected) {
      try {
        const list = await client.listSections(nb);
        for (const section of list) {
          sections.push({
            notebookId: nb.id,
            notebookName: nb.name,
            siteUrl: section.siteUrl,
            sectionPath: section.path,
            sectionName: section.name,
            groupPath: section.groupPath,
          });
        }
      } catch (error) {
        errors.push(
          `List notebook "${nb.name}": ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return { sections, errors };
  }

  async function downloadSection(
    meta: SyncSectionMeta,
    options?: { force?: boolean },
  ): Promise<SectionDownloadResult> {
    const current = await loadCache();
    const client = await getClient();
    const res = await client.downloadSection(
      meta.siteUrl,
      meta.sectionPath,
      options?.force ? undefined : current.sectionETags[meta.sectionPath],
    );
    if (res.status === "unchanged") {
      return { status: "unchanged" };
    }
    return {
      status: "downloaded",
      section: { ...meta, eTag: res.eTag, bytes: res.bytes },
    };
  }

  async function ackSections(
    etags: Record<string, string>,
  ): Promise<OneNoteState> {
    const current = await loadCache();
    await saveCache({
      ...current,
      sectionETags: { ...current.sectionETags, ...etags },
      lastSyncedAt: Date.now(),
    });
    return getState();
  }

  async function pushSection(
    req: OneNotePushRequest,
  ): Promise<OneNotePushResult> {
    const client = await getClient();
    const download = await client.downloadSection(req.siteUrl, req.sectionPath);
    if (download.status !== "downloaded") {
      throw new Error("Could not download the source OneNote section.");
    }
    const mutated = await mutatePageWithOfficeImo(download.bytes, {
      pageId: req.pageId,
      textEdits: req.textEdits,
      newTextBoxes: req.newTextBoxes.map((box) => ({
        elementId: box.id,
        text: box.text,
        x: box.x,
        y: box.y,
        width: box.width,
        fontSize: box.fontSize,
        markdown: box.markdown,
      })),
      images: req.images,
    });
    const staged = mutated.bytes;
    const slash = req.sectionPath.lastIndexOf("/");
    const folder = req.sectionPath.slice(0, slash);
    const name = req.sectionPath.slice(slash + 1);
    const result = await client.uploadSection(
      { siteUrl: req.siteUrl, folder, name },
      staged,
    );
    // The section's eTag is deliberately not recorded: the upload may include
    // changes made in OneNote since the last pull, so the next pull must still
    // download it. Pages whose revision matches are skipped there anyway.
    const current = await loadCache();
    await saveCache({ ...current, lastSyncedAt: Date.now() });
    const parsedAfter = readSection(
      staged.buffer.slice(
        staged.byteOffset,
        staged.byteOffset + staged.byteLength,
      ) as ArrayBuffer,
      [],
    );
    const syncedPage = parsedAfter.pages.find((p) => p.id === req.pageId);
    const revision = syncedPage
      ? await pageFingerprint(syncedPage, parsedAfter.pdfs.get(syncedPage.id))
      : undefined;
    return {
      path: result.path,
      byteLength: result.byteLength,
      name,
      eTag: result.eTag,
      revision,
      mappedTextBoxes: mutated.mappedTextBoxes,
      mappedImages: mutated.mappedImages,
    };
  }

  async function createPage(
    req: OneNoteCreatePageRequest,
  ): Promise<OneNoteCreatePageResult> {
    const client = await getClient();
    const download = await client.downloadSection(req.siteUrl, req.sectionPath);
    if (download.status !== "downloaded") {
      throw new Error("Could not download the target OneNote section.");
    }
    const created = await createPageWithOfficeImo(download.bytes, {
      title: req.title,
      newTextBoxes: req.newTextBoxes?.map((box) => ({
        elementId: box.id,
        text: box.text,
        x: box.x,
        y: box.y,
        width: box.width,
        fontSize: box.fontSize,
        markdown: box.markdown,
      })),
      images: req.images,
    });
    const staged = created.bytes;
    const slash = req.sectionPath.lastIndexOf("/");
    const folder = req.sectionPath.slice(0, slash);
    const name = req.sectionPath.slice(slash + 1);
    const result = await client.uploadSection(
      { siteUrl: req.siteUrl, folder, name },
      staged,
    );
    // Like pushSection, leave the section's eTag unrecorded: the section was
    // just downloaded fresh, so the upload carries any OneNote edits made since
    // the last pull, and recording its eTag would make the next pull skip them.
    const current = await loadCache();
    await saveCache({ ...current, lastSyncedAt: Date.now() });
    const parsedAfter = readSection(
      staged.buffer.slice(
        staged.byteOffset,
        staged.byteOffset + staged.byteLength,
      ) as ArrayBuffer,
      [],
    );
    const syncedPage = parsedAfter.pages.find((p) => p.id === created.pageId);
    const revision = syncedPage
      ? await pageFingerprint(syncedPage, parsedAfter.pdfs.get(syncedPage.id))
      : undefined;
    return {
      pageId: created.pageId,
      path: result.path,
      byteLength: result.byteLength,
      name,
      eTag: result.eTag,
      revision,
      mappedTextBoxes: created.mappedTextBoxes,
      mappedImages: created.mappedImages,
    };
  }

  async function deletePage(
    req: OneNoteDeletePageRequest,
  ): Promise<OneNoteDeletePageResult> {
    const client = await getClient();
    const download = await client.downloadSection(req.siteUrl, req.sectionPath);
    if (download.status !== "downloaded") {
      throw new Error("Could not download the target OneNote section.");
    }
    const staged = await deletePageWithOfficeImo(download.bytes, req.pageId);
    const slash = req.sectionPath.lastIndexOf("/");
    const folder = req.sectionPath.slice(0, slash);
    const name = req.sectionPath.slice(slash + 1);
    const result = await client.uploadSection(
      { siteUrl: req.siteUrl, folder, name },
      staged,
    );
    // Like pushSection, leave the section's eTag unrecorded: the section was
    // just downloaded fresh, so the upload carries any OneNote edits made since
    // the last pull, and recording its eTag would make the next pull skip them.
    const current = await loadCache();
    await saveCache({ ...current, lastSyncedAt: Date.now() });
    return {
      path: result.path,
      name,
      byteLength: result.byteLength,
      eTag: result.eTag,
    };
  }

  return {
    getState,
    saveConfig,
    signIn,
    cancelSignIn,
    signOut,
    discoverNotebooks,
    selectNotebooks,
    listSyncSections,
    downloadSection,
    ackSections,
    pushSection,
    createPage,
    deletePage,
  };
}

export function registerOneNoteIpc(ipcMain: IpcMain, userData: string) {
  const svc = createOneNoteService(userData);
  const log = logger.scope("onenote");
  /** Run an IPC operation, logging any failure before it reaches the renderer. */
  async function logged<T>(
    operation: string,
    context: Record<string, unknown>,
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      log.error(
        `${operation} failed: ${describeFetchError(error)}` +
          (Object.keys(context).length ? `\n  context: ${JSON.stringify(context)}` : "") +
          `\n${formatError(error)}`,
      );
      throw error;
    }
  }
  ipcMain.handle("onenote:state", () => svc.getState());
  ipcMain.handle("onenote:open", async (_, target: OneNoteOpenTarget) => {
    const urls = oneNoteOpenUrls(target);
    if (app.getApplicationNameForProtocol("onenote:")) {
      await shell.openExternal(urls.app);
      return "app";
    }
    await shell.openExternal(urls.web);
    return "web";
  });
  ipcMain.handle("onenote:save-config", (_, cfg: OneNoteConfig) =>
    svc.saveConfig(cfg),
  );
  ipcMain.handle("onenote:sign-in", (event, resource: "read" | "write") =>
    logged("sign-in", { resource }, () =>
      svc.signIn(resource, (status) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send("onenote:device-code", status);
        }
      }),
    ),
  );
  ipcMain.on("onenote:cancel-sign-in", () => svc.cancelSignIn());
  ipcMain.handle("onenote:sign-out", () => svc.signOut());
  ipcMain.handle("onenote:discover", () =>
    logged("discover notebooks", {}, () => svc.discoverNotebooks()),
  );
  ipcMain.handle("onenote:select", (_, ids: string[]) =>
    svc.selectNotebooks(ids),
  );
  ipcMain.handle("onenote:list-sections", () =>
    logged("list sections", {}, () => svc.listSyncSections()),
  );
  ipcMain.handle(
    "onenote:download-section",
    (_, meta: SyncSectionMeta, options?: { force?: boolean }) =>
      logged("download section", { section: meta.sectionPath }, () =>
        svc.downloadSection(meta, { force: options?.force === true }),
      ),
  );
  ipcMain.handle("onenote:ack", (_, etags: Record<string, string>) =>
    svc.ackSections(etags),
  );
  ipcMain.handle("onenote:push", (_, req: OneNotePushRequest) =>
    logged(
      "upload note",
      {
        section: req.sectionPath,
        pageId: req.pageId,
        textEdits: req.textEdits?.length ?? 0,
        newTextBoxes: req.newTextBoxes?.length ?? 0,
        images: req.images?.length ?? 0,
      },
      () => svc.pushSection(req),
    ),
  );
  ipcMain.handle("onenote:create-page", (_, req: OneNoteCreatePageRequest) =>
    logged("create page", { section: req.sectionPath }, () =>
      svc.createPage(req),
    ),
  );
  ipcMain.handle("onenote:delete-page", (_, req: OneNoteDeletePageRequest) =>
    logged("delete page", { section: req.sectionPath }, () =>
      svc.deletePage(req),
    ),
  );
}
