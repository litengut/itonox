import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { BrowserWindow, dialog, type WebContents } from "electron";
import { z } from "zod";
import { defineMainExtension } from "@itonox/core/mainExtensions";
import { formatError } from "@itonox/core/logFormat";
import { writeAtomic } from "@itonox/library/library";
import { normalizeInstagramUrl, parseInstagramExportJson } from "../parse";
import {
  defaultInstagramSettings,
  type InstagramCollection,
  type InstagramProgressEvent,
  type InstagramQueueItem,
  type InstagramQueueState,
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

type InternalQueueJob = {
  item: InstagramQueueItem;
  post?: InstagramSavedPost;
  savedAt?: number;
  vocabulary: string[];
  targetNoteId?: string;
};

const phaseLabels: Record<string, string> = {
  fetching: "Fetching post from Instagram…",
  extracting: "Extracting video frames & audio…",
  transcribing: "Transcribing audio locally…",
  vision: "Analyzing frames…",
  analyzing: "Generating note & tags…",
  searching: "Searching products & places…",
};

export const instagramMainExtension = defineMainExtension({
  id: "instagram",
  activateMain(ext) {
    const stateFile = path.join(ext.userData, "instagram-state.json");
    const queueFile = path.join(ext.userData, "instagram-queue.json");

    // Sequential processing queue state (persisted across restarts)
    const jobs: InternalQueueJob[] = [];
    let queueLoaded = false;
    let queueRunning = false;
    let queuePaused = false;
    let currentController: AbortController | null = null;
    let fetchController: AbortController | null = null;
    let lastSender: WebContents | null = null;

    async function ensureQueueLoaded(): Promise<void> {
      if (queueLoaded) return;
      queueLoaded = true;
      try {
        const raw: unknown = JSON.parse(await fs.readFile(queueFile, "utf8"));
        if (!Array.isArray(raw)) return;
        for (const entry of raw) {
          if (!entry || typeof entry !== "object") continue;
          const job = entry as InternalQueueJob;
          if (!job.item?.id || !job.item?.shortcode || !job.item?.url) continue;
          // Any job that was mid-flight when the app closed goes back to queued.
          if (job.item.status === "processing") {
            job.item.status = "queued";
            job.item.phase = undefined;
          }
          jobs.push(job);
        }
      } catch {
        // No saved queue yet.
      }
    }

    function persistQueue() {
      void fs
        .mkdir(path.dirname(queueFile), { recursive: true, mode: 0o700 })
        .then(() => writeAtomic(queueFile, JSON.stringify(jobs, null, 2) + "\n"))
        .catch(() => {});
    }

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

    function getQueueState(): InstagramQueueState {
      return {
        items: jobs.map((j) => ({ ...j.item })),
        running: queueRunning,
        paused: queuePaused,
      };
    }

    function emitQueue() {
      persistQueue();
      ext.emit("queue", getQueueState());
    }

    function emitProgress(progress: InstagramProgressEvent) {
      ext.emit("progress", progress);
    }

    function isAlreadyQueued(shortcode: string): boolean {
      return jobs.some(
        (j) =>
          j.item.shortcode === shortcode &&
          (j.item.status === "queued" || j.item.status === "processing"),
      );
    }

    async function processQueue() {
      if (queueRunning || queuePaused) return;
      if (!lastSender || lastSender.isDestroyed()) return;

      queueRunning = true;
      emitQueue();

      try {
        while (!queuePaused) {
          const nextJob = jobs.find((j) => j.item.status === "queued");
          if (!nextJob) break;
          if (!lastSender || lastSender.isDestroyed()) break;

          const sender = lastSender;
          const controller = new AbortController();
          currentController = controller;
          const onDestroyed = () => controller.abort();
          sender.once("destroyed", onDestroyed);

          nextJob.item.status = "processing";
          nextJob.item.error = undefined;
          nextJob.item.phase = phaseLabels.fetching;
          emitQueue();

          try {
            const store = await loadStore();
            const post = nextJob.post ?? (await fetchPostByUrl(nextJob.item.url));
            if (nextJob.savedAt) post.savedAt = nextJob.savedAt;
            nextJob.post = post;
            nextJob.item.author = post.author;
            nextJob.item.collection = post.collection;
            emitQueue();

            const analyzed = await analyzeInstagramPost({
              sender,
              post,
              settings: store.settings,
              vocabulary: nextJob.vocabulary,
              signal: controller.signal,
              onPhase: (phase) => {
                nextJob.item.phase = phaseLabels[phase] ?? `${phase}…`;
                emitQueue();
                const doneCount = jobs.filter((j) => j.item.status === "done").length;
                emitProgress({
                  phase,
                  current: doneCount + 1,
                  total: jobs.length,
                  message: `${nextJob.item.phase} (@${post.author})`,
                });
              },
            });

            nextJob.item.status = "done";
            nextJob.item.title = analyzed.analysis.title;
            nextJob.item.phase = undefined;
            nextJob.item.finishedAt = Date.now();
            emitQueue();

            // Emit each finished note immediately so it appears in Nox right away!
            ext.emit("item-ready", {
              queueId: nextJob.item.id,
              targetNoteId: nextJob.targetNoteId,
              item: analyzed,
            });

            store.lastSyncedAt = Date.now();
            store.lastError = undefined;
            await saveStore(store).catch(() => {});
          } catch (error) {
            if (controller.signal.aborted) {
              nextJob.item.status = queuePaused ? "queued" : "canceled";
              nextJob.item.phase = undefined;
              emitQueue();
              break;
            }
            const msg = formatError(error);
            ext.log.warn(`Instagram queue item ${nextJob.item.shortcode} failed: ${msg}`);
            nextJob.item.status = "failed";
            nextJob.item.phase = undefined;
            nextJob.item.error = msg;
            nextJob.item.finishedAt = Date.now();
            emitQueue();
          } finally {
            sender.removeListener("destroyed", onDestroyed);
            currentController = null;
          }
        }
      } finally {
        queueRunning = false;
        emitQueue();
      }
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
    ext.handle("queue-status", async () => {
      await ensureQueueLoaded();
      return getQueueState();
    });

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

    ext.handle("resolve-media", async (url: unknown) => {
      const rawUrl = z.string().min(1).parse(url);
      return resolveMediaForPlayback(rawUrl);
    });

    ext.handle("queue-pause", () => {
      queuePaused = true;
      currentController?.abort();
      emitQueue();
      return getQueueState();
    });

    ext.handle(
      "queue-resume",
      async (sender: WebContents) => {
        await ensureQueueLoaded();
        lastSender = sender;
        queuePaused = false;
        emitQueue();
        void processQueue();
        return getQueueState();
      },
      { sender: true },
    );

    ext.handle(
      "queue-retry-failed",
      async (sender: WebContents, queueId?: unknown) => {
        await ensureQueueLoaded();
        lastSender = sender;
        const targetId = typeof queueId === "string" ? queueId : undefined;
        for (const job of jobs) {
          if (targetId && job.item.id !== targetId) continue;
          if (job.item.status === "failed" || job.item.status === "canceled") {
            job.item.status = "queued";
            job.item.error = undefined;
            job.item.phase = undefined;
            job.item.finishedAt = undefined;
          }
        }
        queuePaused = false;
        emitQueue();
        void processQueue();
        return getQueueState();
      },
      { sender: true },
    );

    ext.handle("queue-clear-done", async () => {
      await ensureQueueLoaded();
      for (let i = jobs.length - 1; i >= 0; i--) {
        const s = jobs[i].item.status;
        if (s === "done" || s === "failed" || s === "canceled") {
          jobs.splice(i, 1);
        }
      }
      emitQueue();
      return getQueueState();
    });

    ext.handle("queue-remove", async (queueId: unknown) => {
      await ensureQueueLoaded();
      const id = z.string().min(1).parse(queueId);
      const idx = jobs.findIndex((j) => j.item.id === id);
      if (idx !== -1 && jobs[idx].item.status !== "processing") {
        jobs.splice(idx, 1);
        emitQueue();
      }
      return getQueueState();
    });

    ext.handle("cancel", () => {
      queuePaused = false;
      fetchController?.abort();
      fetchController = null;
      for (const job of jobs) {
        if (job.item.status === "queued") {
          job.item.status = "canceled";
        }
      }
      currentController?.abort();
      emitQueue();
      return { canceled: true };
    });

    /** Fetch new saved posts from Instagram and stream them into the queue one page at a time. */
    ext.handle(
      "sync",
      async (
        sender: WebContents,
        payload: {
          existingShortcodes?: string[];
          vocabulary?: string[];
          collectionId?: string;
        } = {},
      ) => {
        await ensureQueueLoaded();
        lastSender = sender;
        const store = await loadStore();
        const existing = new Set(
          Array.isArray(payload.existingShortcodes) ? payload.existingShortcodes : [],
        );
        const vocabulary = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
        const collectionId = payload.collectionId ?? store.settings.selectedCollectionId;
        const collectionName = store.collections.find((c) => c.id === collectionId)?.name;

        fetchController?.abort();
        const controller = new AbortController();
        fetchController = controller;
        let added = 0;

        try {
          const { skipped } = await fetchSavedPosts({
            collectionId: collectionId || undefined,
            collectionName,
            limit: store.settings.maxItemsPerSync,
            existingShortcodes: existing,
            signal: controller.signal,
            onBatch: (batch) => {
              let batchAdded = 0;
              for (const post of batch) {
                if (isAlreadyQueued(post.shortcode)) continue;
                jobs.push({
                  item: {
                    id: randomUUID(),
                    shortcode: post.shortcode,
                    url: post.url,
                    author: post.author,
                    collection: post.collection,
                    status: "queued",
                    addedAt: Date.now(),
                  },
                  post,
                  vocabulary,
                });
                added++;
                batchAdded++;
              }
              if (batchAdded > 0) {
                queuePaused = false;
                emitQueue();
                void processQueue();
              }
            },
          });

          return { added, skipped, queue: getQueueState() };
        } finally {
          if (fetchController === controller) fetchController = null;
        }
      },
      { sender: true },
    );

    /** Enqueue a single Instagram post/Reel URL (can be called even while queue is running). */
    ext.handle(
      "import-url",
      async (
        sender: WebContents,
        rawUrl: unknown,
        vocabulary: unknown = [],
        targetNoteId?: unknown,
      ) => {
        await ensureQueueLoaded();
        lastSender = sender;
        const url = z.string().min(1).parse(rawUrl);
        const normalized = normalizeInstagramUrl(url);
        if (!normalized) {
          throw new Error("Please enter a valid Instagram post or Reel URL.");
        }
        const vocab = Array.isArray(vocabulary)
          ? vocabulary.filter((v): v is string => typeof v === "string")
          : [];
        const noteId = typeof targetNoteId === "string" ? targetNoteId : undefined;

        if (!isAlreadyQueued(normalized.shortcode)) {
          jobs.push({
            item: {
              id: randomUUID(),
              shortcode: normalized.shortcode,
              url: normalized.url,
              status: "queued",
              addedAt: Date.now(),
            },
            vocabulary: vocab,
            targetNoteId: noteId,
          });
        }

        queuePaused = false;
        emitQueue();
        void processQueue();
        return { added: 1, queue: getQueueState() };
      },
      { sender: true },
    );

    /** Pick an Instagram export `saved_posts.json` and enqueue all unsynced posts. */
    ext.handle(
      "import-export-file",
      async (
        sender: WebContents,
        payload: {
          existingShortcodes?: string[];
          vocabulary?: string[];
        } = {},
      ) => {
        await ensureQueueLoaded();
        lastSender = sender;
        const parent = BrowserWindow.fromWebContents(sender);
        const picked = await dialog.showOpenDialog(parent ?? undefined!, {
          title: "Import Instagram saved_posts.json",
          filters: [{ name: "Instagram JSON Export", extensions: ["json"] }],
          properties: ["openFile"],
        });
        const filePath = picked.filePaths[0];
        if (picked.canceled || !filePath) {
          return { added: 0, skipped: 0, canceled: true, queue: getQueueState() };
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
        const fresh = entries.filter((entry) => !existing.has(entry.shortcode));
        const skipped = entries.length - fresh.length;
        const todo =
          store.settings.maxItemsPerSync > 0
            ? fresh.slice(0, store.settings.maxItemsPerSync)
            : fresh;

        let added = 0;
        for (const entry of todo) {
          if (isAlreadyQueued(entry.shortcode)) continue;
          jobs.push({
            item: {
              id: randomUUID(),
              shortcode: entry.shortcode,
              url: entry.url,
              author: entry.author,
              status: "queued",
              addedAt: Date.now(),
            },
            savedAt: entry.savedAt,
            vocabulary,
          });
          added++;
        }

        queuePaused = false;
        emitQueue();
        void processQueue();
        return { added, skipped, queue: getQueueState() };
      },
      { sender: true },
    );
  },
});
