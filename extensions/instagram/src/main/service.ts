import fs from "node:fs/promises";
import path from "node:path";
import { BrowserWindow, dialog } from "electron";
import type { HostClient } from "@nox/core/hostClient";
import { z } from "zod";
import { defineMainExtension } from "@nox/core/mainExtensions";
import { formatError } from "@nox/core/logFormat";
import { writeAtomic } from "@nox/library/library";
import { parseInstagramExportJson } from "../parse";
import {
  defaultInstagramSettings,
  type AnalyzedInstagramItem,
  type ExportedInstagramEntry,
  type InstagramCollection,
  type InstagramProgressEvent,
  type InstagramSavedPost,
  type InstagramStatus,
} from "../types";
import { analyzeInstagramPost } from "./analyze";
import {
  connectWithSessionCookie,
  disconnectInstagram,
  fetchCollections,
  fetchLoggedInUsername,
  fetchPostByUrl,
  fetchSavedPosts,
  getInstagramSessionInfo,
  openInstagramInBrowser,
  openInstagramLoginWindow,
  resolveMediaForPlayback,
} from "./instagramApi";
import { detectLocalTools } from "./media";

const settingsSchema = z.object({
  visionModel: z.string().catch(defaultInstagramSettings.visionModel),
  analysisModel: z.string().catch(defaultInstagramSettings.analysisModel),
  searchModel: z.string().catch(defaultInstagramSettings.searchModel),
  searchMode: z.enum(["auto", "always", "off"]).catch(defaultInstagramSettings.searchMode),
  transcription: z
    .enum(["auto", "mlx-whisper", "whisper-cli", "macos-speech", "off"])
    .catch(defaultInstagramSettings.transcription),
  ollamaUrl: z.string().catch(defaultInstagramSettings.ollamaUrl),
  maxItemsPerSync: z
    .number()
    .int()
    .min(0)
    .max(5000)
    .catch(defaultInstagramSettings.maxItemsPerSync),
  concurrency: z
    .number()
    .int()
    .min(1)
    .max(6)
    .catch(defaultInstagramSettings.concurrency),
  selectedCollectionId: z.string().catch(""),
});

const storeSchema = z.object({
  settings: settingsSchema.catch(defaultInstagramSettings),
  username: z.string().optional(),
  collections: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        count: z.number().optional(),
      }),
    )
    .catch([]),
  lastSyncedAt: z.number().optional(),
  lastError: z.string().optional(),
});

type PersistedStore = z.infer<typeof storeSchema>;

export const instagramMainExtension = defineMainExtension({
  id: "instagram",
  activateMain(ext) {
    /** The Electron window of a client, to parent dialogs to. */
    const windowOf = (client: HostClient) =>
      (ext.nativeWindow?.(client) as BrowserWindow | null | undefined) ?? null;
    const stateFile = path.join(ext.userData, "instagram-state.json");
    // Clean up any legacy queue file from earlier builds — queue state lives on notes now.
    void fs.rm(path.join(ext.userData, "instagram-queue.json"), { force: true }).catch(() => {});

    let fetchController: AbortController | null = null;
    const activeAnalyses = new Map<string, AbortController>();

    async function loadStore(): Promise<PersistedStore> {
      try {
        const raw: unknown = JSON.parse(await fs.readFile(stateFile, "utf8"));
        return storeSchema.parse(raw);
      } catch {
        return {
          settings: { ...defaultInstagramSettings },
          collections: [],
        };
      }
    }

    async function saveStore(store: PersistedStore): Promise<void> {
      await fs.mkdir(path.dirname(stateFile), { recursive: true, mode: 0o700 });
      await writeAtomic(stateFile, JSON.stringify(store, null, 2) + "\n");
    }

    function emitProgress(progress: InstagramProgressEvent) {
      ext.emit("progress", progress);
    }

    async function buildStatus(): Promise<InstagramStatus> {
      const store = await loadStore();
      const [sessionInfo, tools] = await Promise.all([
        getInstagramSessionInfo(),
        detectLocalTools(store.settings.ollamaUrl),
      ]);

      const settings = { ...store.settings };
      if (tools.ollamaModels.length) {
        const preferred =
          tools.ollamaModels.find((m) => m.startsWith("gemma4:e4b")) ??
          tools.ollamaModels[0];
        if (
          settings.visionModel.startsWith("local:") &&
          !tools.ollamaModels.includes(settings.visionModel.slice("local:".length))
        ) {
          settings.visionModel = `local:${preferred}`;
        }
        if (
          settings.analysisModel.startsWith("local:") &&
          !tools.ollamaModels.includes(settings.analysisModel.slice("local:".length))
        ) {
          settings.analysisModel = `local:${preferred}`;
        }
      }

      let username = store.username;
      let collections: InstagramCollection[] = store.collections;
      if (sessionInfo.connected && !username) {
        username = await fetchLoggedInUsername();
        if (username) {
          store.username = username;
          await saveStore(store).catch(() => {});
        }
      }
      if (!sessionInfo.connected) {
        username = undefined;
        collections = [];
      }

      return {
        connected: sessionInfo.connected,
        username,
        userId: sessionInfo.userId,
        settings,
        collections,
        tools,
        lastSyncedAt: store.lastSyncedAt,
        lastError: store.lastError,
      };
    }

    ext.handle("status", () => buildStatus());

    ext.handle("save-settings", async (partial: unknown) => {
      const store = await loadStore();
      const merged = settingsSchema.parse({
        ...store.settings,
        ...(typeof partial === "object" && partial !== null ? partial : {}),
      });
      store.settings = merged;
      await saveStore(store);
      return buildStatus();
    });

    ext.handle(
      "connect",
      async (client: HostClient) => {
        const parent = windowOf(client);
        const result = await openInstagramLoginWindow(parent);
        const store = await loadStore();
        if (result.connected) {
          store.username = await fetchLoggedInUsername();
          store.collections = await fetchCollections().catch(() => []);
          store.lastError = undefined;
          await saveStore(store);
        }
        return buildStatus();
      },
      { client: true },
    );

    ext.handle("open-login-browser", async () => {
      await openInstagramInBrowser();
      return { opened: true };
    });

    ext.handle("connect-cookie", async (rawCookie: unknown) => {
      const value = z.string().min(1).parse(rawCookie);
      await connectWithSessionCookie(value);
      const store = await loadStore();
      store.username = await fetchLoggedInUsername();
      store.collections = await fetchCollections().catch(() => []);
      store.lastError = undefined;
      await saveStore(store);
      return buildStatus();
    });

    ext.handle("disconnect", async () => {
      await disconnectInstagram();
      const store = await loadStore();
      store.username = undefined;
      store.collections = [];
      store.lastError = undefined;
      await saveStore(store);
      return buildStatus();
    });

    ext.handle("collections", async () => {
      const collections = await fetchCollections();
      const store = await loadStore();
      store.collections = collections;
      await saveStore(store);
      return collections;
    });

    ext.handle("resolve-media", async (url: unknown) => {
      const rawUrl = z.string().min(1).parse(url);
      return resolveMediaForPlayback(rawUrl);
    });

    ext.handle("cancel", () => {
      fetchController?.abort();
      fetchController = null;
      for (const controller of activeAnalyses.values()) {
        controller.abort();
      }
      activeAnalyses.clear();
      return { canceled: true };
    });

    /**
     * Fetch saved posts from Instagram and emit each page immediately via
     * `"posts-fetched"` so the renderer creates queued notes right away.
     */
    ext.handle(
      "fetch-saves",
      async (
        payload: {
          existingShortcodes?: string[];
          collectionId?: string;
        } = {},
      ) => {
        const store = await loadStore();
        const existing = new Set(
          Array.isArray(payload.existingShortcodes) ? payload.existingShortcodes : [],
        );
        const collectionId = payload.collectionId ?? store.settings.selectedCollectionId;
        const collectionName = store.collections.find((c) => c.id === collectionId)?.name;

        fetchController?.abort();
        const controller = new AbortController();
        fetchController = controller;

        try {
          const { posts, skipped } = await fetchSavedPosts({
            collectionId: collectionId || undefined,
            collectionName,
            limit: store.settings.maxItemsPerSync,
            existingShortcodes: existing,
            signal: controller.signal,
            onBatch: (batch) => {
              if (batch.length) ext.emit("posts-fetched", batch);
            },
          });
          store.lastSyncedAt = Date.now();
          store.lastError = undefined;
          await saveStore(store).catch(() => {});
          return { fetched: posts.length, skipped };
        } catch (error) {
          if (!controller.signal.aborted) {
            store.lastError = formatError(error);
            await saveStore(store).catch(() => {});
          }
          throw error;
        } finally {
          if (fetchController === controller) fetchController = null;
        }
      },
    );

    /** Fetch a single Instagram post/Reel metadata payload by URL. */
    ext.handle("fetch-url", async (rawUrl: unknown): Promise<InstagramSavedPost> => {
      const url = z.string().min(1).parse(rawUrl);
      return fetchPostByUrl(url);
    });

    /** Pick an Instagram export `saved_posts.json` and return its parsed entries. */
    ext.handle(
      "pick-export-file",
      async (
        client: HostClient,
      ): Promise<{ entries: ExportedInstagramEntry[]; canceled?: boolean }> => {
        const parent = windowOf(client);
        const picked = await dialog.showOpenDialog(parent ?? undefined!, {
          title: "Import Instagram saved_posts.json",
          filters: [{ name: "Instagram JSON Export", extensions: ["json"] }],
          properties: ["openFile"],
        });
        const filePath = picked.filePaths[0];
        if (picked.canceled || !filePath) {
          return { entries: [], canceled: true };
        }
        const raw: unknown = JSON.parse(await fs.readFile(filePath, "utf8"));
        const entries = parseInstagramExportJson(raw);
        if (!entries.length) {
          throw new Error("No saved Instagram posts were found in that JSON file.");
        }
        return { entries };
      },
      { client: true },
    );

    /** Analyze a single Instagram post (supports concurrent runs keyed by noteId). */
    ext.handle(
      "analyze-post",
      async (
        client: HostClient,
        payload: {
          noteId?: string;
          url: string;
          post?: InstagramSavedPost;
          vocabulary?: string[];
        },
      ): Promise<AnalyzedInstagramItem> => {
        const store = await loadStore();
        const key = payload.noteId || payload.url;
        const controller = new AbortController();
        activeAnalyses.set(key, controller);
        const onDestroyed = () => controller.abort();
        const unsubscribe = client.onClose(onDestroyed);
        const timeout = setTimeout(() => controller.abort(), 240_000);

        try {
          if (!payload.post) {
            emitProgress({
              noteId: payload.noteId,
              phase: "fetching",
              stepIndex: 1,
              totalSteps: 5,
              message: "Fetching fresh post metadata & media URL from Instagram…",
            });
          }
          const post = payload.post ?? (await fetchPostByUrl(payload.url));
          const vocabulary = Array.isArray(payload.vocabulary)
            ? payload.vocabulary.filter((v): v is string => typeof v === "string")
            : [];
          return await analyzeInstagramPost({
            client,
            runtime: { cwd: ext.workingDirectory, packaged: ext.packaged },
            post,
            settings: store.settings,
            vocabulary,
            signal: controller.signal,
            saveSharedAsset: (data, mimeType) =>
              ext.library().writeSharedAsset(data, mimeType),
            onProgress: (event) => {
              emitProgress({
                noteId: payload.noteId,
                ...event,
              });
            },
          });
        } finally {
          clearTimeout(timeout);
          unsubscribe();
          if (activeAnalyses.get(key) === controller) {
            activeAnalyses.delete(key);
          }
        }
      },
      { client: true },
    );
  },
});
