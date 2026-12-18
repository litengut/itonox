import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { app, clipboard, safeStorage, shell } from "electron";
import { defineMainExtension } from "@itonox/core/mainExtensions";
import { publishDrawing } from "./publish";
import { oneNoteOpenUrls, type OneNoteOpenTarget } from "@itonox/ext-onenote/links";
import { writeAtomic } from "@itonox/library/library";
import { formatError } from "@itonox/core/logFormat";
import {
  describeFetchError,
  isAccessDeniedError,
  normalizeSharePointOrigin,
  SharePointAuth,
  SharePointClient,
  type AuthSession,
} from "../format/sharepoint";
import {
  pageFingerprint,
  readSection,
} from "../format/read-section";
import {
  createPageWithOfficeImo,
  deletePageWithOfficeImo,
  mutatePageWithOfficeImo,
} from "../format/writer";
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
  OneNoteApi,
  OneNoteState,
  SectionDownloadResult,
  SectionListResult,
  SyncSectionMeta,
} from "@itonox/ext-onenote/types";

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

/** The parsed file, or null when it is missing or not JSON. Validate it before use. */
async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return null;
  }
}

const sessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresAt: z.number(),
});
const authStoreSchema = z.object({
  read: sessionSchema.optional(),
  write: sessionSchema.optional(),
});
const notebookSchema = z.object({
  id: z.string(),
  name: z.string(),
  siteUrl: z.string(),
  folder: z.string(),
});
const configField = z.string().catch("");
/** The cache file, repaired field by field: a bad field falls back, the rest is kept. */
const cacheSchema = z.object({
  config: z
    .object({ clientId: configField, tenant: configField, sharePointOrigin: configField })
    .catch({ clientId: "", tenant: "", sharePointOrigin: "" }),
  notebooks: z.array(notebookSchema).catch([]),
  selectedNotebookIds: z.array(z.string()).catch([]),
  sectionETags: z.record(z.string(), z.string()).catch({}),
  eTagsVersion: z.number().optional().catch(undefined),
  lastSyncedAt: z.number().optional().catch(undefined),
});
const encryptedAuthSchema = z.object({ encrypted: z.string() });

function toWriterTextBox(box: OneNotePushRequest["newTextBoxes"][number]) {
  return {
    elementId: box.id,
    text: box.text,
    x: box.x,
    y: box.y,
    width: box.width,
    fontSize: box.fontSize,
    markdown: box.markdown,
  };
}

async function readPageRevision(bytes: Uint8Array, pageId: string) {
  const { pages, pdfs } = readSection(
    bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer,
  );
  const page = pages.find((candidate) => candidate.id === pageId);
  return page ? pageFingerprint(page, pdfs.get(page.id)) : undefined;
}

function createOneNoteService(userData: string) {
  const cachePath = path.join(userData, "onenote-cache.json");
  const authPath = path.join(userData, "onenote-auth.json");

  let cache: CacheData | null = null;
  let sessions: AuthStore | null = null;
  let signInAbort: AbortController | null = null;

  async function loadCache(): Promise<CacheData> {
    if (cache) return cache;
    const parsed = cacheSchema.safeParse(await readJson(cachePath));
    const raw = parsed.success ? parsed.data : undefined;
    cache = {
      config: raw?.config ?? EMPTY_CACHE.config,
      notebooks: raw?.notebooks ?? [],
      selectedNotebookIds: raw?.selectedNotebookIds ?? [],
      // eTags from an older version may mark sections as pulled when they
      // hold OneNote edits that were never imported: drop them once, so the
      // next sync downloads every section again.
      sectionETags:
        raw?.eTagsVersion === ETAGS_VERSION ? raw.sectionETags : {},
      eTagsVersion: ETAGS_VERSION,
      lastSyncedAt: raw?.lastSyncedAt,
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
    const raw = encryptedAuthSchema.safeParse(await readJson(authPath));
    if (!raw.success) return sessions;
    try {
      const json = safeStorage.decryptString(Buffer.from(raw.data.encrypted, "base64"));
      const parsed = authStoreSchema.parse(JSON.parse(json));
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
    const inaccessibleNotebookIds: string[] = [];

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
        if (isAccessDeniedError(error)) {
          inaccessibleNotebookIds.push(nb.id);
        }
        errors.push(
          `List notebook "${nb.name}": ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return {
      sections,
      errors,
      ...(inaccessibleNotebookIds.length ? { inaccessibleNotebookIds } : {}),
    };
  }

  async function downloadSection(
    meta: SyncSectionMeta,
    options?: { force?: boolean },
  ): Promise<SectionDownloadResult> {
    const current = await loadCache();
    const client = await getClient();
    const readOnlyPromise = client.isSectionReadOnly(
      meta.siteUrl,
      meta.sectionPath,
    );
    let res;
    try {
      res = await client.downloadSection(
        meta.siteUrl,
        meta.sectionPath,
        options?.force ? undefined : current.sectionETags[meta.sectionPath],
      );
    } catch (error) {
      void readOnlyPromise.catch(() => {});
      if (isAccessDeniedError(error)) {
        return {
          status: "no-access",
          error: error instanceof Error ? error.message : String(error),
        };
      }
      throw error;
    }
    const readOnly = await readOnlyPromise;
    if (res.status === "unchanged") {
      return {
        status: "unchanged",
        ...(readOnly !== undefined ? { readOnly } : {}),
      };
    }
    return {
      status: "downloaded",
      section: {
        ...meta,
        eTag: res.eTag,
        bytes: res.bytes,
        ...(readOnly !== undefined ? { readOnly } : {}),
      },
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

  async function uploadSection(
    client: SharePointClient,
    { siteUrl, sectionPath }: Pick<SyncSectionMeta, "siteUrl" | "sectionPath">,
    bytes: Uint8Array,
  ) {
    const slash = sectionPath.lastIndexOf("/");
    const folder = sectionPath.slice(0, slash);
    const name = sectionPath.slice(slash + 1);
    const result = await client.uploadSection(
      { siteUrl, folder, name },
      bytes,
    );
    // The section's eTag is deliberately not recorded: the upload may include
    // changes made in OneNote since the last pull, so the next pull must still
    // download it. Pages whose revision matches are skipped there anyway.
    const current = await loadCache();
    await saveCache({ ...current, lastSyncedAt: Date.now() });
    return {
      path: result.path,
      byteLength: result.byteLength,
      name,
      eTag: result.eTag,
    };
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
      newTextBoxes: req.newTextBoxes.map(toWriterTextBox),
      images: req.images,
    });
    const staged = mutated.bytes;
    const result = await uploadSection(client, req, staged);
    const revision = await readPageRevision(staged, req.pageId);
    return {
      ...result,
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
      newTextBoxes: req.newTextBoxes?.map(toWriterTextBox),
      images: req.images,
    });
    const staged = created.bytes;
    const result = await uploadSection(client, req, staged);
    const revision = await readPageRevision(staged, created.pageId);
    return {
      pageId: created.pageId,
      ...result,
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
    if (req.expectedRevision !== undefined &&
        (!req.expectedRevision || await readPageRevision(download.bytes, req.pageId) !== req.expectedRevision)) {
      throw new Error("The original page changed in OneNote. Sync before retrying.");
    }
    const staged = await deletePageWithOfficeImo(download.bytes, req.pageId);
    const { path, name, byteLength, eTag } = await uploadSection(
      client,
      req,
      staged,
    );
    return { path, name, byteLength, eTag };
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

/** OneNote's main-process handlers on `ext:onenote:<method>`. */
export const oneNoteMainExtension = defineMainExtension({
  id: "onenote",
  activateMain(ext) {
    const svc = createOneNoteService(ext.userData);
    /** Run an operation, logging any failure before it reaches the renderer. */
    async function logged<T>(
      operation: string,
      context: Record<string, unknown>,
      run: () => Promise<T>,
    ): Promise<T> {
      try {
        return await run();
      } catch (error) {
        ext.log.error(
          `${operation} failed: ${describeFetchError(error)}` +
            (Object.keys(context).length ? `\n  context: ${JSON.stringify(context)}` : "") +
            `\n${formatError(error)}`,
        );
        throw error;
      }
    }
    const handlers: {
      [K in keyof OneNoteApi]: (...args: Parameters<OneNoteApi[K]>) => ReturnType<OneNoteApi[K]>;
    } = {
      state: () => svc.getState(),
      open: async (target) => {
        const urls = oneNoteOpenUrls(target);
        if (app.getApplicationNameForProtocol("onenote:")) {
          await shell.openExternal(urls.app);
          return "app";
        }
        await shell.openExternal(urls.web);
        return "web";
      },
      "save-config": (config) => svc.saveConfig(config),
      "sign-in": (resource) =>
        logged("sign-in", { resource }, () =>
          svc.signIn(resource, (status) => ext.emit("device-code", status)),
        ),
      "cancel-sign-in": async () => svc.cancelSignIn(),
      "sign-out": () => svc.signOut(),
      discover: () => logged("discover notebooks", {}, () => svc.discoverNotebooks()),
      select: (ids) => svc.selectNotebooks(ids),
      "list-sections": () => logged("list sections", {}, () => svc.listSyncSections()),
      "download-section": (meta, options) =>
        logged("download section", { section: meta.sectionPath }, () =>
          svc.downloadSection(meta, { force: options?.force === true }),
        ),
      ack: (etags) => svc.ackSections(etags),
      push: (request) =>
        logged(
          "upload note",
          {
            section: request.sectionPath,
            pageId: request.pageId,
            textEdits: request.textEdits?.length ?? 0,
            newTextBoxes: request.newTextBoxes?.length ?? 0,
            images: request.images?.length ?? 0,
          },
          () => svc.pushSection(request),
        ),
      "create-page": (request) =>
        logged("create page", { section: request.sectionPath }, () => svc.createPage(request)),
      "delete-page": (request) =>
        logged("delete page", { section: request.sectionPath }, () => svc.deletePage(request)),
      publish: (sectionPath, png) => publishDrawing(sectionPath, png),
    };
    for (const [method, fn] of Object.entries(handlers))
      ext.handle(method, fn as (...args: never[]) => unknown);
  },
});
