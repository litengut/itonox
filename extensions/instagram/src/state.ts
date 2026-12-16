import "@itonox/workspace/augment";
import { createSignal } from "solid-js";
import type { Services } from "@itonox/core/extensions";
import { isKind, noteTitle } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import { formatError } from "@itonox/core/logFormat";
import "./augment";
import {
  instagramApi,
  onInstagramItemReady,
  onInstagramProgress,
  onInstagramQueue,
} from "./client";
import {
  appendReelToLocationMarkdown,
  buildLocationNoteMarkdown,
  buildLocationNoteTags,
  toLocationMeta,
} from "./parse";
import type {
  AnalyzedInstagramItem,
  InstagramProgressEvent,
  InstagramQueueState,
  InstagramSettings,
  InstagramStatus,
} from "./types";

type InstagramServices = Pick<Services, "notes" | "spaces" | "ui">;

export type InstagramState = ReturnType<typeof createInstagramState>;

export function createInstagramState(services: InstagramServices) {
  const [status, setStatus] = createSignal<InstagramStatus | null>(null);
  const [queue, setQueue] = createSignal<InstagramQueueState>({
    items: [],
    running: false,
    paused: false,
  });
  const [noteIdsByQueueId, setNoteIdsByQueueId] = createSignal<
    Record<string, string>
  >({});
  const [busy, setBusy] = createSignal(false);
  const [progress, setProgress] = createSignal<InstagramProgressEvent | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const stopProgress = onInstagramProgress((event) => {
    setProgress(event);
  });
  const stopQueue = onInstagramQueue((next) => {
    setQueue(next);
  });
  const stopItemReady = onInstagramItemReady((event) => {
    const noteId = createOrUpdateNote(event.item, event.targetNoteId);
    setNoteIdsByQueueId((prev) => ({ ...prev, [event.queueId]: noteId }));
    services.ui.message(`Imported "${event.item.analysis.title}".`);
  });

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
        const mergedMeta = {
          ...prevMeta,
          ...meta,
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
        services.notes.create("markdown", {
          text,
          properties: {
            title: loc.name.trim(),
            description: (loc.description || loc.reelNotes || loc.address || "").slice(
              0,
              180,
            ),
            tags: buildLocationNoteTags(loc),
            "instagram:location-meta": meta,
          },
        });
      }
    }
  }

  function createOrUpdateNote(item: AnalyzedInstagramItem, targetNoteId?: string): string {
    const existing =
      targetNoteId
        ? services.notes.get(targetNoteId)
        : services.notes
            .latest()
            .find((note) => prop(note, "instagram:link")?.shortcode === item.link.shortcode);

    let noteId: string;
    if (existing && isKind(existing, "markdown")) {
      services.notes.update(
        existing.id,
        (current) => ({
          ...current,
          text: item.markdown,
          properties: {
            ...current.properties,
            title: item.analysis.title,
            description: item.analysis.summary.slice(0, 180),
            tags: item.tags,
            "instagram:link": item.link,
          },
        }),
        "sync",
      );
      noteId = existing.id;
    } else {
      const created = services.notes.create("markdown", {
        text: item.markdown,
        properties: {
          title: item.analysis.title,
          description: item.analysis.summary.slice(0, 180),
          tags: item.tags,
          "instagram:link": item.link,
        },
      });
      noteId = created.id;
    }

    upsertLocationNotes(item);
    return noteId;
  }

  async function refreshStatus() {
    try {
      const [next, nextQueue] = await Promise.all([
        instagramApi.invoke("status"),
        instagramApi.invoke("queue-status"),
      ]);
      setStatus(next);
      setQueue(nextQueue);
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
      return next;
    } catch (err) {
      setError(formatError(err));
      return null;
    }
  }

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      const next = await instagramApi.invoke("connect");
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
      setBusy(false);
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
    setBusy(true);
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
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      const next = await instagramApi.invoke("disconnect");
      setStatus(next);
      services.ui.message("Disconnected Instagram.");
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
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
    setBusy(true);
    setError(null);
    try {
      const result = await instagramApi.invoke("sync", {
        existingShortcodes: collectExistingShortcodes(),
        vocabulary: collectTagVocabulary(),
        collectionId: status()?.settings.selectedCollectionId || undefined,
      });
      setQueue(result.queue);
      if (result.added > 0) {
        services.ui.message(
          `Queued ${result.added} Instagram save${result.added === 1 ? "" : "s"} for processing${
            result.skipped ? ` (${result.skipped} already imported)` : ""
          }.`,
        );
      } else {
        services.ui.message(
          result.skipped
            ? `All ${result.skipped} fetched saves are already in Nox.`
            : "No new Instagram saves found.",
        );
      }
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Instagram sync failed: ${msg}`);
    } finally {
      setBusy(false);
    }
  }

  async function importUrl(rawUrl: string, targetNoteId?: string) {
    setError(null);
    try {
      const result = await instagramApi.invoke(
        "import-url",
        rawUrl,
        collectTagVocabulary(),
        targetNoteId,
      );
      setQueue(result.queue);
      services.ui.message("Added Instagram post to the processing queue.");
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Instagram import failed: ${msg}`);
    }
  }

  async function importExportFile() {
    setBusy(true);
    setError(null);
    try {
      const result = await instagramApi.invoke("import-export-file", {
        existingShortcodes: collectExistingShortcodes(),
        vocabulary: collectTagVocabulary(),
      });
      if (result.canceled) return;
      setQueue(result.queue);
      services.ui.message(
        `Queued ${result.added} save${result.added === 1 ? "" : "s"} from export.`,
      );
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Export import failed: ${msg}`);
    } finally {
      setBusy(false);
    }
  }

  async function reanalyzeNote(noteId: string) {
    const note = services.notes.get(noteId);
    const link = note ? prop(note, "instagram:link") : undefined;
    if (!link?.url) return;
    await importUrl(link.url, noteId);
  }

  async function pauseQueue() {
    const next = await instagramApi.invoke("queue-pause");
    setQueue(next);
  }

  async function resumeQueue() {
    const next = await instagramApi.invoke("queue-resume");
    setQueue(next);
  }

  async function retryFailed(queueId?: string) {
    const next = await instagramApi.invoke("queue-retry-failed", queueId);
    setQueue(next);
  }

  async function clearDone() {
    const next = await instagramApi.invoke("queue-clear-done");
    setQueue(next);
  }

  async function removeQueueItem(queueId: string) {
    const next = await instagramApi.invoke("queue-remove", queueId);
    setQueue(next);
  }

  async function cancel() {
    await instagramApi.invoke("cancel").catch(() => {});
  }

  function openNoteForQueueItem(queueId: string, shortcode: string) {
    const knownId = noteIdsByQueueId()[queueId];
    if (knownId) {
      services.spaces.open({ type: "note", id: knownId });
      services.ui.closeSettings();
      return;
    }
    const found = services.notes
      .latest()
      .find((note) => prop(note, "instagram:link")?.shortcode === shortcode);
    if (found) {
      services.spaces.open({ type: "note", id: found.id });
      services.ui.closeSettings();
    }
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
    queue,
    noteIdsByQueueId,
    busy,
    progress,
    error,
    refreshStatus,
    saveSettings,
    connect,
    openLoginInBrowser,
    connectWithCookie,
    disconnect,
    refreshCollections,
    sync,
    cancel,
    pauseQueue,
    resumeQueue,
    retryFailed,
    clearDone,
    removeQueueItem,
    openNoteForQueueItem,
    importUrl,
    importExportFile,
    reanalyzeNote,
    promptImportUrl,
    dispose: () => {
      stopProgress();
      stopQueue();
      stopItemReady();
    },
  };
}
