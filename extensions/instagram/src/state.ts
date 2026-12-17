import "@itonox/workspace/augment";
import { createSignal } from "solid-js";
import type { Services } from "@itonox/core/extensions";
import { isKind, noteTitle } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import { formatError } from "@itonox/core/logFormat";
import "./augment";
import {
  instagramApi,
  onInstagramProgress,
  onPostsFetched,
} from "./client";
import {
  appendReelToLocationMarkdown,
  buildInitialInstagramNoteMarkdown,
  buildLocationNoteMarkdown,
  buildLocationNoteTags,
  initialPostTitle,
  normalizeInstagramUrl,
  normalizeLocationType,
  toLocationMeta,
} from "./parse";
import { readInstagramStatus } from "./properties";
import type {
  AnalyzedInstagramItem,
  InstagramLink,
  InstagramNoteStatus,
  InstagramProgressEvent,
  InstagramSavedPost,
  InstagramSettings,
  InstagramStatus,
} from "./types";

type InstagramServices = Pick<Services, "notes" | "spaces" | "ui">;

export type ActiveJobTelemetry = InstagramProgressEvent & {
  startedAt: number;
};

export type NoteQueueRow = {
  noteId: string;
  title: string;
  link: InstagramLink;
  status: InstagramNoteStatus;
};

export type InstagramState = ReturnType<typeof createInstagramState>;

export function createInstagramState(services: InstagramServices) {
  const [status, setStatus] = createSignal<InstagramStatus | null>(null);
  const [fetching, setFetching] = createSignal(false);
  const [working, setWorking] = createSignal(false);
  const [paused, setPaused] = createSignal(false);
  const [activeJobs, setActiveJobs] = createSignal<Record<string, ActiveJobTelemetry>>({});
  const [clock, setClock] = createSignal(Date.now());
  const [error, setError] = createSignal<string | null>(null);

  // Ephemeral in-memory cache of recently fetched API payloads (never written to disk).
  const fetchedPostsByShortcode = new Map<string, InstagramSavedPost>();
  const inFlightIds = new Set<string>();
  let clockTimer: ReturnType<typeof setInterval> | null = null;

  function ensureClock(running: boolean) {
    if (running && !clockTimer) {
      setClock(Date.now());
      clockTimer = setInterval(() => setClock(Date.now()), 1000);
    } else if (!running && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  }

  const stopProgress = onInstagramProgress((event) => {
    if (!event.noteId) return;
    const id = event.noteId;
    setActiveJobs((prev) => ({
      ...prev,
      [id]: {
        ...event,
        startedAt: prev[id]?.startedAt ?? Date.now(),
      },
    }));
  });

  const stopFetched = onPostsFetched((posts) => {
    let added = 0;
    for (const post of posts) {
      if (createQueuedNoteFromPost(post)) added++;
    }
    if (added > 0 && !paused()) {
      void runWorker();
    }
  });

  /** Derive the queue directly from all Instagram notes in the Nox library. */
  function queueRows(): NoteQueueRow[] {
    const rows: NoteQueueRow[] = [];
    for (const note of services.notes.all()) {
      const link = prop(note, "instagram:link");
      if (!link) continue;
      const derivedStatus = readInstagramStatus(note) ?? "queued";
      rows.push({
        noteId: note.id,
        title: noteTitle(note) || `@${link.author}`,
        link,
        status: derivedStatus,
      });
    }
    // Processing first, then queued, then failed, then analyzed, then skipped.
    const order: Record<InstagramNoteStatus, number> = {
      processing: 0,
      queued: 1,
      failed: 2,
      analyzed: 3,
      skipped: 4,
    };
    rows.sort((a, b) => order[a.status] - order[b.status]);
    return rows;
  }

  function collectExistingShortcodes(): string[] {
    const codes: string[] = [];
    for (const note of services.notes.latest()) {
      const link = prop(note, "instagram:link");
      if (link?.shortcode) codes.push(link.shortcode);
    }
    return codes;
  }

  function collectTagVocabulary(): string[] {
    const counts = new Map<string, number>();
    for (const note of services.notes.latest()) {
      const tags = note.properties.tags;
      if (!Array.isArray(tags)) continue;
      for (const tag of tags) {
        if (typeof tag === "string" && tag.trim()) {
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag)
      .slice(0, 200);
  }

  /** Create a real Markdown note immediately from the Instagram API response with status = "queued". */
  function createQueuedNoteFromPost(post: InstagramSavedPost): string | null {
    fetchedPostsByShortcode.set(post.shortcode, post);
    const existing = services.notes
      .latest()
      .find((note) => prop(note, "instagram:link")?.shortcode === post.shortcode);
    if (existing) return null;

    const tags = ["instagram"];
    if (post.collection) {
      const slug = post.collection
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      if (slug) tags.push(`instagram/${slug}`);
    }

    const link: InstagramLink = {
      mediaId: post.mediaId,
      shortcode: post.shortcode,
      url: post.url,
      author: post.author,
      ...(post.collection && { collection: post.collection }),
      ...(post.nativeLocation?.name && { location: post.nativeLocation.name }),
      ...(post.savedAt && { savedAt: post.savedAt }),
      status: "queued",
    };

    const created = services.notes.create("markdown", {
      text: buildInitialInstagramNoteMarkdown(post),
      properties: {
        title: initialPostTitle(post),
        description: post.caption.trim().slice(0, 180) || `Instagram save by @${post.author}`,
        tags,
        "no-ai-index": true,
        "instagram:status": "queued",
        "instagram:link": link,
      },
    });
    return created.id;
  }

  function setNoteStatus(
    noteId: string,
    nextStatus: InstagramNoteStatus,
    errorMsg?: string,
  ) {
    const note = services.notes.get(noteId);
    const prev = note ? prop(note, "instagram:link") : undefined;
    if (!note || !prev) return;
    const nextLink: InstagramLink = {
      ...prev,
      status: nextStatus,
      ...(errorMsg ? { error: errorMsg } : {}),
    };
    if (!errorMsg) delete nextLink.error;
    services.notes.update(
      noteId,
      (current) => ({
        ...current,
        properties: {
          ...current.properties,
          "instagram:status": nextStatus,
          "instagram:link": nextLink,
        },
      }),
      "sync",
    );
  }

  function upsertLocationNotes(item: AnalyzedInstagramItem) {
    for (const loc of item.analysis.locations) {
      const normalizedName = loc.name.trim().toLowerCase();
      if (!normalizedName) continue;
      const meta = toLocationMeta(loc);
      const existing = services.notes.latest().find((note) => {
        if (!isKind(note, "markdown")) return false;
        const existingMeta = prop(note, "instagram:location-meta");
        if (existingMeta?.name.trim().toLowerCase() === normalizedName) return true;
        return noteTitle(note).trim().toLowerCase() === normalizedName;
      });

      if (existing && isKind(existing, "markdown")) {
        const prevMeta = prop(existing, "instagram:location-meta");
        const coordinates = meta.coordinates ?? prevMeta?.coordinates;
        const lat = meta.lat ?? prevMeta?.lat;
        const lng = meta.lng ?? prevMeta?.lng;
        const address = meta.address ?? prevMeta?.address;
        const imageUrl = meta.imageUrl ?? prevMeta?.imageUrl;
        const existingType = normalizeLocationType(
          existing.properties["instagram:location-type"],
        );
        const resolvedType =
          existingType && existingType !== "other"
            ? existingType
            : meta.type ?? prevMeta?.type ?? "other";
        const mergedMeta = {
          ...prevMeta,
          ...meta,
          type: resolvedType,
          ...(coordinates !== undefined && { coordinates }),
          ...(lat !== undefined && { lat }),
          ...(lng !== undefined && { lng }),
          ...(address !== undefined && { address }),
          ...(imageUrl !== undefined && { imageUrl }),
        };
        const updatedText = appendReelToLocationMarkdown(
          existing.text,
          loc,
          item.analysis.title,
          item.post.author,
        );
        services.notes.update(
          existing.id,
          (current) => ({
            ...current,
            text: updatedText,
            properties: {
              ...current.properties,
              "instagram:location-type": resolvedType,
              "instagram:location-meta": mergedMeta,
            },
          }),
          "sync",
        );
      } else {
        const text = buildLocationNoteMarkdown(
          loc,
          item.analysis.title,
          item.post.author,
        );
        const locationType = meta.type ?? "other";
        services.notes.create("markdown", {
          text,
          properties: {
            title: loc.name.trim(),
            description: (loc.description || loc.reelNotes || loc.address || "").slice(
              0,
              180,
            ),
            tags: buildLocationNoteTags(loc),
            "instagram:location-type": locationType,
            "instagram:location-meta": { ...meta, type: locationType },
          },
        });
      }
    }
  }

  function applyAnalyzedItem(noteId: string, item: AnalyzedInstagramItem) {
    const existing = services.notes.get(noteId);
    if (!existing || !isKind(existing, "markdown")) return;
    services.notes.update(
      noteId,
      (current) => ({
        ...current,
        text: item.markdown,
        properties: {
          ...current.properties,
          title: item.analysis.title,
          description: item.analysis.summary.slice(0, 180),
          tags: item.tags,
          "no-ai-index": true,
          "instagram:status": "analyzed",
          "instagram:link": { ...item.link, status: "analyzed" },
        },
      }),
      "sync",
    );
    upsertLocationNotes(item);
  }

  /** Claim the next queued (or recovered stale processing) note not already in flight. */
  function claimNextNote() {
    return services.notes.latest().find((note) => {
      if (inFlightIds.has(note.id)) return false;
      const s = readInstagramStatus(note);
      return s === "queued" || s === "processing";
    });
  }

  async function processSingleNote(noteId: string) {
    const note = services.notes.get(noteId);
    const link = note ? prop(note, "instagram:link") : undefined;
    if (!note || !link) return;

    inFlightIds.add(noteId);
    setActiveJobs((prev) => ({
      ...prev,
      [noteId]: {
        noteId,
        phase: "fetching",
        stepIndex: 1,
        totalSteps: 5,
        message: "Starting analysis…",
        startedAt: Date.now(),
      },
    }));
    setNoteStatus(noteId, "processing");

    try {
      const cachedPost = fetchedPostsByShortcode.get(link.shortcode);
      const analyzed = await instagramApi.invoke("analyze-post", {
        noteId,
        url: link.url,
        post: cachedPost,
        vocabulary: collectTagVocabulary(),
      });
      fetchedPostsByShortcode.delete(link.shortcode);
      applyAnalyzedItem(noteId, analyzed);
    } catch (err) {
      const msg = formatError(err);
      if (paused() || /abort|cancel/i.test(msg)) {
        setNoteStatus(noteId, "queued");
      } else {
        setNoteStatus(noteId, "failed", msg);
      }
    } finally {
      inFlightIds.delete(noteId);
      setActiveJobs((prev) => {
        const next = { ...prev };
        delete next[noteId];
        return next;
      });
    }
  }

  /** Parallel worker pool: keeps up to `settings.concurrency` notes processing simultaneously. */
  function runWorker() {
    if (paused()) return;
    const maxConcurrent = Math.max(
      1,
      Math.min(6, status()?.settings.concurrency ?? 3),
    );
    while (!paused() && inFlightIds.size < maxConcurrent) {
      const nextNote = claimNextNote();
      if (!nextNote) break;
      setWorking(true);
      ensureClock(true);
      void processSingleNote(nextNote.id).finally(() => {
        if (!paused()) runWorker();
        if (inFlightIds.size === 0) {
          setWorking(false);
          ensureClock(false);
        }
      });
    }
  }

  function recoverStaleProcessing() {
    for (const note of services.notes.latest()) {
      if (inFlightIds.has(note.id)) continue;
      if (readInstagramStatus(note) === "processing") {
        setNoteStatus(note.id, "queued");
      }
    }
  }

  async function refreshStatus() {
    recoverStaleProcessing();
    try {
      const next = await instagramApi.invoke("status");
      setStatus(next);
      setError(null);
      return next;
    } catch (err) {
      setError(formatError(err));
      return null;
    }
  }

  async function saveSettings(partial: Partial<InstagramSettings>) {
    try {
      const next = await instagramApi.invoke("save-settings", partial);
      setStatus(next);
      setError(null);
      if (partial.concurrency !== undefined && working() && !paused()) {
        runWorker();
      }
      return next;
    } catch (err) {
      setError(formatError(err));
      return null;
    }
  }

  async function connect() {
    setFetching(true);
    setError(null);
    try {
      const next = await instagramApi.invoke("connect");
      setStatus(next);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setFetching(false);
    }
  }

  async function openLoginInBrowser() {
    setError(null);
    try {
      await instagramApi.invoke("open-login-browser");
    } catch (err) {
      setError(formatError(err));
    }
  }

  async function connectWithCookie(rawCookie: string) {
    if (!rawCookie.trim()) {
      setError("Paste your Instagram sessionid cookie first.");
      return;
    }
    setFetching(true);
    setError(null);
    try {
      const next = await instagramApi.invoke("connect-cookie", rawCookie);
      setStatus(next);
      if (next.connected) {
        services.ui.message(
          next.username
            ? `Connected Instagram as @${next.username}.`
            : "Connected to Instagram.",
        );
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setFetching(false);
    }
  }

  async function disconnect() {
    setFetching(true);
    setError(null);
    try {
      const next = await instagramApi.invoke("disconnect");
      setStatus(next);
      services.ui.message("Disconnected Instagram.");
    } catch (err) {
      setError(formatError(err));
    } finally {
      setFetching(false);
    }
  }

  async function refreshCollections() {
    try {
      await instagramApi.invoke("collections");
      await refreshStatus();
    } catch (err) {
      setError(formatError(err));
    }
  }

  async function sync() {
    setFetching(true);
    setError(null);
    setPaused(false);
    try {
      const result = await instagramApi.invoke("fetch-saves", {
        existingShortcodes: collectExistingShortcodes(),
        collectionId: status()?.settings.selectedCollectionId || undefined,
      });
      if (result.fetched > 0) {
        services.ui.message(
          `Created ${result.fetched} queued Instagram note${result.fetched === 1 ? "" : "s"}${
            result.skipped ? ` (${result.skipped} already in Nox)` : ""
          }.`,
        );
      } else {
        services.ui.message(
          result.skipped
            ? `All ${result.skipped} saved posts are already in Nox.`
            : "No new Instagram saves found.",
        );
      }
      await refreshStatus();
      void runWorker();
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Instagram sync failed: ${msg}`);
    } finally {
      setFetching(false);
    }
  }

  async function importUrl(rawUrl: string) {
    setError(null);
    const normalized = normalizeInstagramUrl(rawUrl);
    if (!normalized) {
      setError("Please enter a valid Instagram post or Reel URL.");
      return;
    }
    try {
      const post = await instagramApi.invoke("fetch-url", normalized.url);
      const existing = services.notes
        .latest()
        .find((note) => prop(note, "instagram:link")?.shortcode === post.shortcode);
      if (existing) {
        fetchedPostsByShortcode.set(post.shortcode, post);
        setNoteStatus(existing.id, "queued");
      } else {
        createQueuedNoteFromPost(post);
      }
      setPaused(false);
      void runWorker();
      services.ui.message(`Queued Instagram post by @${post.author}.`);
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Instagram import failed: ${msg}`);
    }
  }

  async function importExportFile() {
    setFetching(true);
    setError(null);
    try {
      const picked = await instagramApi.invoke("pick-export-file");
      if (picked.canceled || !picked.entries.length) return;
      const existing = new Set(collectExistingShortcodes());
      const max = status()?.settings.maxItemsPerSync ?? 0;
      const fresh = picked.entries.filter((e) => !existing.has(e.shortcode));
      const todo = max > 0 ? fresh.slice(0, max) : fresh;

      for (const entry of todo) {
        createQueuedNoteFromPost({
          mediaId: entry.shortcode,
          shortcode: entry.shortcode,
          url: entry.url,
          kind: entry.kind,
          mediaType: entry.kind === "reel" ? "video" : "image",
          caption: "",
          author: entry.author || "unknown",
          savedAt: entry.savedAt,
          imageUrls: [],
        });
      }
      setPaused(false);
      void runWorker();
      services.ui.message(
        `Created ${todo.length} queued note${todo.length === 1 ? "" : "s"} from export.`,
      );
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Export import failed: ${msg}`);
    } finally {
      setFetching(false);
    }
  }

  function skipNote(noteId: string) {
    const note = services.notes.get(noteId);
    if (!note || !prop(note, "instagram:link")) return;
    setNoteStatus(noteId, "skipped");
  }

  function reanalyzeNote(noteId: string) {
    const note = services.notes.get(noteId);
    if (!note || !prop(note, "instagram:link")) return;
    setNoteStatus(noteId, "queued");
    setPaused(false);
    void runWorker();
    services.ui.message("Queued note for AI re-analysis.");
  }

  async function pauseQueue() {
    setPaused(true);
    await instagramApi.invoke("cancel").catch(() => {});
  }

  function resumeQueue() {
    setPaused(false);
    void runWorker();
  }

  function retryFailed(noteId?: string) {
    for (const row of queueRows()) {
      if (noteId && row.noteId !== noteId) continue;
      if (row.status === "failed") {
        setNoteStatus(row.noteId, "queued");
      }
    }
    setPaused(false);
    void runWorker();
  }

  function openNote(noteId: string) {
    services.spaces.open({ type: "note", id: noteId });
    services.ui.closeSettings();
  }

  function promptImportUrl() {
    services.ui.ask({
      title: "Import Instagram Reel or Post",
      label: "Instagram URL",
      value: "",
      detail:
        "Paste a permanent link like https://www.instagram.com/reels/Dd9sFhsJsbN/",
      confirmLabel: "Add to queue",
      confirm: (value) => {
        const trimmed = value.trim();
        if (!trimmed) throw new Error("Enter an Instagram URL.");
        void importUrl(trimmed);
      },
    });
  }

  return {
    status,
    queueRows,
    busy: fetching,
    working,
    paused,
    activeJobs,
    clock,
    error,
    refreshStatus,
    saveSettings,
    connect,
    openLoginInBrowser,
    connectWithCookie,
    disconnect,
    refreshCollections,
    sync,
    pauseQueue,
    resumeQueue,
    retryFailed,
    openNote,
    importUrl,
    importExportFile,
    reanalyzeNote,
    skipNote,
    promptImportUrl,
    dispose: () => {
      ensureClock(false);
      stopProgress();
      stopFetched();
    },
  };
}
