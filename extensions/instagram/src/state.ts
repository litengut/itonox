import "@itonox/workspace/augment";
import { createSignal } from "solid-js";
import type { Services } from "@itonox/core/extensions";
import { isKind, noteTitle } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import { formatError } from "@itonox/core/logFormat";
import "./augment";
import { instagramApi, onInstagramProgress } from "./client";
import {
  appendReelToLocationMarkdown,
  buildLocationNoteMarkdown,
  buildLocationNoteTags,
  toLocationMeta,
} from "./parse";
import type {
  AnalyzedInstagramItem,
  InstagramProgressEvent,
  InstagramSettings,
  InstagramStatus,
} from "./types";

type InstagramServices = Pick<Services, "notes" | "spaces" | "ui">;

export type InstagramState = ReturnType<typeof createInstagramState>;

export function createInstagramState(services: InstagramServices) {
  const [status, setStatus] = createSignal<InstagramStatus | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [progress, setProgress] = createSignal<InstagramProgressEvent | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const stopListening = onInstagramProgress((event) => {
    setProgress(event);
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
    if (busy()) return;
    setBusy(true);
    setError(null);
    setProgress({
      phase: "fetching",
      current: 0,
      total: status()?.settings.maxItemsPerSync ?? 20,
      message: "Starting Instagram sync…",
    });
    try {
      const result = await instagramApi.invoke("sync", {
        existingShortcodes: collectExistingShortcodes(),
        vocabulary: collectTagVocabulary(),
        collectionId: status()?.settings.selectedCollectionId || undefined,
      });

      let lastId: string | undefined;
      for (const item of result.items) {
        lastId = createOrUpdateNote(item);
      }

      const parts = [
        `Imported ${result.items.length} Instagram save${result.items.length === 1 ? "" : "s"}`,
      ];
      if (result.skipped > 0) parts.push(`${result.skipped} already imported`);
      if (result.failed.length > 0) parts.push(`${result.failed.length} failed`);
      services.ui.message(parts.join(" · ") + ".");

      if (lastId && result.items.length === 1) {
        services.spaces.open({ type: "note", id: lastId });
      }
      await refreshStatus();
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Instagram sync failed: ${msg}`);
    } finally {
      setBusy(false);
    }
  }

  async function importUrl(rawUrl: string) {
    if (busy()) return;
    setBusy(true);
    setError(null);
    setProgress({
      phase: "fetching",
      current: 1,
      total: 1,
      message: "Importing Instagram post…",
    });
    try {
      const item = await instagramApi.invoke("import-url", rawUrl, collectTagVocabulary());
      const noteId = createOrUpdateNote(item);
      services.spaces.open({ type: "note", id: noteId });
      services.ui.message(`Imported "${item.analysis.title}".`);
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Instagram import failed: ${msg}`);
    } finally {
      setBusy(false);
    }
  }

  async function importExportFile() {
    if (busy()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await instagramApi.invoke("import-export-file", {
        existingShortcodes: collectExistingShortcodes(),
        vocabulary: collectTagVocabulary(),
      });
      if (result.canceled) return;
      for (const item of result.items) {
        createOrUpdateNote(item);
      }
      services.ui.message(
        `Imported ${result.items.length} save${result.items.length === 1 ? "" : "s"} from export.`,
      );
      await refreshStatus();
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
    if (!link?.url || busy()) return;
    setBusy(true);
    setError(null);
    try {
      const item = await instagramApi.invoke("import-url", link.url, collectTagVocabulary());
      createOrUpdateNote(item, noteId);
      services.ui.message(`Re-analyzed "${item.analysis.title}".`);
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      services.ui.message(`Re-analysis failed: ${msg}`);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    await instagramApi.invoke("cancel").catch(() => {});
  }

  function promptImportUrl() {
    services.ui.ask({
      title: "Import Instagram Reel or Post",
      label: "Instagram URL",
      value: "",
      detail:
        "Paste a permanent link like https://www.instagram.com/reels/Dd9sFhsJsbN/",
      confirmLabel: "Import",
      confirm: (value) => {
        const trimmed = value.trim();
        if (!trimmed) throw new Error("Enter an Instagram URL.");
        void importUrl(trimmed);
      },
    });
  }

  return {
    status,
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
    importUrl,
    importExportFile,
    reanalyzeNote,
    promptImportUrl,
    dispose: stopListening,
  };
}
