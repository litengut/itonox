import fs from "node:fs/promises";
import path from "node:path";
import { BrowserWindow, dialog, type WebContents } from "electron";
import { z } from "zod";
import { defineMainExtension } from "@itonox/core/mainExtensions";
import { formatError } from "@itonox/core/logFormat";
import { writeAtomic } from "@itonox/library/library";
import { parseInstagramExportJson } from "../parse";
import {
  defaultInstagramSettings,
  type AnalyzedInstagramItem,
  type InstagramCollection,
  type InstagramProgressEvent,
  type InstagramSettings,
  type InstagramStatus,
  type InstagramSyncResult,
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
    .min(1)
    .max(200)
    .catch(defaultInstagramSettings.maxItemsPerSync),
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
    const stateFile = path.join(ext.userData, "instagram-state.json");
    let activeController: AbortController | null = null;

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

      // If the default local model isn't installed, pick the first available local model cleanly.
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
      async (sender: WebContents) => {
        const parent = BrowserWindow.fromWebContents(sender);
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
      { sender: true },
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

    ext.handle("cancel", () => {
      activeController?.abort();
      return { canceled: true };
    });

    ext.handle("resolve-media", async (url: unknown) => {
      const rawUrl = z.string().min(1).parse(url);
      return resolveMediaForPlayback(rawUrl);
    });

    ext.handle(
      "sync",
      async (
        sender: WebContents,
        payload: {
          existingShortcodes?: string[];
          vocabulary?: string[];
          collectionId?: string;
        } = {},
      ): Promise<InstagramSyncResult> => {
        if (activeController) {
          throw new Error("An Instagram sync is already running.");
        }
        const controller = new AbortController();
        activeController = controller;
        const onDestroyed = () => controller.abort();
        sender.once("destroyed", onDestroyed);

        const store = await loadStore();
        const existing = new Set(
          Array.isArray(payload.existingShortcodes) ? payload.existingShortcodes : [],
        );
        const vocabulary = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
        const collectionId = payload.collectionId ?? store.settings.selectedCollectionId;
        const collectionName = store.collections.find((c) => c.id === collectionId)?.name;

        try {
          emitProgress({
            phase: "fetching",
            current: 0,
            total: store.settings.maxItemsPerSync,
            message: "Fetching saved posts from Instagram…",
          });

          const { posts, skipped } = await fetchSavedPosts({
            collectionId: collectionId || undefined,
            collectionName,
            limit: store.settings.maxItemsPerSync,
            existingShortcodes: existing,
            signal: controller.signal,
          });

          const items: AnalyzedInstagramItem[] = [];
          const failed: InstagramSyncResult["failed"] = [];

          for (let i = 0; i < posts.length; i++) {
            if (controller.signal.aborted) break;
            const post = posts[i];
            const label = `@${post.author}`;
            try {
              const analyzed = await analyzeInstagramPost({
                sender,
                post,
                settings: store.settings,
                vocabulary,
                signal: controller.signal,
                onPhase: (phase) => {
                  const verb =
                    phase === "extracting"
                      ? "Reading media"
                      : phase === "transcribing"
                        ? "Transcribing audio locally"
                        : phase === "vision"
                          ? "Analyzing frames"
                          : phase === "searching"
                            ? "Searching products & places"
                            : "Generating note & tags";
                  emitProgress({
                    phase,
                    current: i + 1,
                    total: posts.length,
                    message: `${i + 1}/${posts.length}: ${verb} (${label})…`,
                  });
                },
              });
              items.push(analyzed);
            } catch (error) {
              if (controller.signal.aborted) break;
              const msg = formatError(error);
              ext.log.warn(`Instagram analysis failed for ${post.shortcode}: ${msg}`);
              failed.push({ shortcode: post.shortcode, url: post.url, error: msg });
            }
          }

          store.lastSyncedAt = Date.now();
          store.lastError = undefined;
          await saveStore(store);

          emitProgress({
            phase: "done",
            current: items.length,
            total: posts.length,
            message: controller.signal.aborted
              ? "Sync canceled."
              : `Imported ${items.length} save${items.length === 1 ? "" : "s"}.`,
          });

          return {
            items,
            skipped,
            failed,
            ...(controller.signal.aborted && { canceled: true }),
          };
        } catch (error) {
          const msg = formatError(error);
          if (!controller.signal.aborted) {
            store.lastError = msg;
            await saveStore(store).catch(() => {});
          }
          throw error;
        } finally {
          sender.removeListener("destroyed", onDestroyed);
          activeController = null;
        }
      },
      { sender: true },
    );

    ext.handle(
      "import-url",
      async (
        sender: WebContents,
        rawUrl: unknown,
        vocabulary: unknown = [],
      ): Promise<AnalyzedInstagramItem> => {
        const url = z.string().min(1).parse(rawUrl);
        const vocab = Array.isArray(vocabulary)
          ? vocabulary.filter((v): v is string => typeof v === "string")
          : [];
        const store = await loadStore();
        const controller = new AbortController();
        const onDestroyed = () => controller.abort();
        sender.once("destroyed", onDestroyed);

        try {
          emitProgress({
            phase: "fetching",
            current: 1,
            total: 1,
            message: "Loading post from Instagram…",
          });
          const post = await fetchPostByUrl(url);
          const analyzed = await analyzeInstagramPost({
            sender,
            post,
            settings: store.settings,
            vocabulary: vocab,
            signal: controller.signal,
            onPhase: (phase) => {
              emitProgress({
                phase,
                current: 1,
                total: 1,
                message: `Processing @${post.author} (${phase})…`,
              });
            },
          });
          emitProgress({
            phase: "done",
            current: 1,
            total: 1,
            message: `Imported "${analyzed.analysis.title}".`,
          });
          return analyzed;
        } finally {
          sender.removeListener("destroyed", onDestroyed);
        }
      },
      { sender: true },
    );

    ext.handle(
      "import-export-file",
      async (
        sender: WebContents,
        payload: {
          existingShortcodes?: string[];
          vocabulary?: string[];
        } = {},
      ): Promise<InstagramSyncResult & { canceled?: boolean }> => {
        const parent = BrowserWindow.fromWebContents(sender);
        const picked = await dialog.showOpenDialog(parent ?? undefined!, {
          title: "Import Instagram saved_posts.json",
          filters: [{ name: "Instagram JSON Export", extensions: ["json"] }],
          properties: ["openFile"],
        });
        const filePath = picked.filePaths[0];
        if (picked.canceled || !filePath) {
          return { items: [], skipped: 0, failed: [], canceled: true };
        }

        const raw: unknown = JSON.parse(await fs.readFile(filePath, "utf8"));
        const entries = parseInstagramExportJson(raw);
        if (!entries.length) {
          throw new Error("No saved Instagram posts were found in that JSON file.");
        }

        const store = await loadStore();
        const existing = new Set(
          Array.isArray(payload.existingShortcodes) ? payload.existingShortcodes : [],
        );
        const vocabulary = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
        const todo = entries
          .filter((entry) => !existing.has(entry.shortcode))
          .slice(0, store.settings.maxItemsPerSync);
        const skipped = entries.length - entries.filter((e) => !existing.has(e.shortcode)).length;

        const controller = new AbortController();
        activeController = controller;
        const onDestroyed = () => controller.abort();
        sender.once("destroyed", onDestroyed);

        const items: AnalyzedInstagramItem[] = [];
        const failed: InstagramSyncResult["failed"] = [];

        try {
          for (let i = 0; i < todo.length; i++) {
            if (controller.signal.aborted) break;
            const entry = todo[i];
            try {
              emitProgress({
                phase: "fetching",
                current: i + 1,
                total: todo.length,
                message: `${i + 1}/${todo.length}: Fetching ${entry.shortcode}…`,
              });
              const post = await fetchPostByUrl(entry.url);
              if (entry.savedAt) post.savedAt = entry.savedAt;
              const analyzed = await analyzeInstagramPost({
                sender,
                post,
                settings: store.settings,
                vocabulary,
                signal: controller.signal,
                onPhase: (phase) => {
                  emitProgress({
                    phase,
                    current: i + 1,
                    total: todo.length,
                    message: `${i + 1}/${todo.length}: ${phase} (@${post.author})…`,
                  });
                },
              });
              items.push(analyzed);
            } catch (error) {
              if (controller.signal.aborted) break;
              failed.push({
                shortcode: entry.shortcode,
                url: entry.url,
                error: formatError(error),
              });
            }
          }
          emitProgress({
            phase: "done",
            current: items.length,
            total: todo.length,
            message: `Imported ${items.length} save${items.length === 1 ? "" : "s"} from export.`,
          });
          return { items, skipped, failed };
        } finally {
          sender.removeListener("destroyed", onDestroyed);
          activeController = null;
        }
      },
      { sender: true },
    );
  },
});
