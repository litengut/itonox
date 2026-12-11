/**
 * OneNote sync actions without UI: uploading a note to a section, syncing
 * the open note or every selected notebook, and the persisted sync log.
 * The Solid panels in OneNotePanel.tsx and the app store call these.
 */
import { itonox } from "../src/app/bridge";
import { createSignal } from "solid-js";
import { exportToSvg } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { diffSceneForOneNote } from "@itonox/onenote";
import type { Note } from "../src/notes";
import {
  groupFallbackElements,
  mergeDownloadedSection,
  oneNoteTags,
  pushNoteToOneNote,
  replaceOneNoteTags,
  stampSyncedElements,
  svgToHighDpiPng,
} from "./sync";
import type {
  OneNoteConfig,
  OneNotePushImage,
  OneNotePushResult,
  OneNoteSectionTarget,
  OneNoteSignInStatus,
  OneNoteState,
} from "./types";

export interface OneNoteSyncContext {
  getLatestNotes: () => Note[];
  activeNote?: Note;
  getActiveScene: () => {
    elements: readonly ExcalidrawElement[];
    files: BinaryFiles;
    background: string;
  };
  onCommitNotes: (notes: Note[]) => void;
  /**
   * Shows a note changed by sync in the open canvas, so its next save does
   * not overwrite the change; `linksOnly` copies just element customData.
   */
  onReloadCanvas?: (noteId: string, linksOnly?: boolean) => void;
  onStatusMessage: (message: string) => void;
  onSynced?: () => void;
}

export type SyncLogEntry = {
  id: string;
  at: number;
  level: "info" | "success" | "error";
  message: string;
};

import { readPreference, writePreference } from "../src/app/preferences";

const SYNC_LOG_KEY = "oneNoteSyncLog";
const MAX_SYNC_LOGS = 40;

function loadSyncLog(): SyncLogEntry[] {
  const parsed = readPreference<unknown>(
    SYNC_LOG_KEY,
    "itonox-onenote-sync-log",
  );
  return Array.isArray(parsed)
    ? (parsed.slice(0, MAX_SYNC_LOGS) as SyncLogEntry[])
    : [];
}

const [syncLog, setSyncLog] = createSignal<SyncLogEntry[]>(
  typeof window !== "undefined" ? loadSyncLog() : [],
  { ownedWrite: true },
);

/** The OneNote sync log, newest first. A signal: call it. */
export { syncLog };

export function appendSyncLog(level: SyncLogEntry["level"], message: string) {
  const entry: SyncLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: Date.now(),
    level,
    message,
  };
  const next = [entry, ...syncLog()].slice(0, MAX_SYNC_LOGS);
  setSyncLog(next);
  writePreference(SYNC_LOG_KEY, next, "itonox-onenote-sync-log");
}

export function clearSyncLog() {
  setSyncLog([]);
  writePreference(SYNC_LOG_KEY, undefined, "itonox-onenote-sync-log");
}

export function formatLogTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function errorMessage(error: unknown): string {
  return String(error instanceof Error ? error.message : error).replace(
    /^Error invoking remote method '[^']+': Error: /,
    "",
  );
}

export function formatLastSync(lastSyncedAt?: number, now = Date.now()): string {
  if (!lastSyncedAt) return "Not synced yet";
  const seconds = Math.max(0, Math.floor((now - lastSyncedAt) / 1000));
  if (seconds < 45) return "Synced just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Synced ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Synced ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Synced ${days}d ago`;
}

export async function renderFallbackElementPng(
  fallbackElements: readonly ExcalidrawElement[],
  files: BinaryFiles,
  background: string,
) {
  const exportPadding = 4;
  const svg = await exportToSvg({
    elements: fallbackElements,
    files,
    appState: {
      exportBackground: false,
      exportScale: 3,
      viewBackgroundColor: background,
    },
    exportPadding,
  });
  return svgToHighDpiPng(svg, exportPadding, 4096);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Create a new page in the target OneNote section for `note`, uploading any
 * existing canvas text boxes / 3x High-DPI drawings (or markdown lines) and
 * returning the note linked to that OneNote page + managed tag.
 */
export async function uploadNoteToOneNoteSection(
  note: Note,
  section: OneNoteSectionTarget,
  scene?: {
    elements: readonly ExcalidrawElement[];
    files: BinaryFiles;
    background: string;
  },
): Promise<Note> {
  const newTextBoxes: Array<{
    id: string;
    text: string;
    x: number;
    y: number;
    width: number;
    fontSize?: number;
    markdown?: boolean;
  }> = [];
  const images: OneNotePushImage[] = [];
  const imageUnits: Array<{
    unitKey: string;
    elementIds: string[];
    x: number;
    y: number;
  }> = [];
  const sourceElements =
    note.kind === "canvas" ? scene?.elements ?? note.elements ?? [] : [];

  if (note.kind === "canvas") {
    const elements = sourceElements;
    const files = scene?.files ?? note.files ?? {};
    const background = scene?.background ?? "#ffffff";
    const plan = diffSceneForOneNote("", elements, {});
    newTextBoxes.push(...plan.newTextBoxes);
    if (plan.fallbackElementIds.length) {
      const idSet = new Set(plan.fallbackElementIds);
      const fallback = elements.filter((el) => !el.isDeleted && idSet.has(el.id));
      for (const unit of groupFallbackElements(fallback)) {
        const unitKey = `el-${unit.elements[0]!.id}`;
        const rendered = await renderFallbackElementPng(
          unit.elements,
          files,
          background,
        );
        const bytes = new Uint8Array(await rendered.blob.arrayBuffer());
        const x = Math.round(unit.minX + (rendered.offsetX ?? 0));
        const y = Math.round(unit.minY + (rendered.offsetY ?? 0));
        images.push({
          elementId: unitKey,
          extension: "png",
          bytes: bytesToBase64(bytes),
          x,
          y,
          width: Math.max(4, rendered.width),
          height: Math.max(4, rendered.height),
        });
        imageUnits.push({
          unitKey,
          elementIds: unit.elements.map((e) => e.id),
          x,
          y,
        });
      }
    }
  } else if (note.markdown?.trim()) {
    newTextBoxes.push({
      id: "md-body",
      text: note.markdown,
      x: 48,
      y: 120,
      width: 600,
      markdown: true,
    });
  }

  let offsetX = 0;
  let offsetY = 0;
  let minX = Infinity;
  let minY = Infinity;
  for (const box of newTextBoxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
  }
  for (const img of images) {
    minX = Math.min(minX, img.x);
    minY = Math.min(minY, img.y);
  }
  if (Number.isFinite(minX) && minX < 48) offsetX = 48 - minX;
  if (Number.isFinite(minY) && minY < 120) offsetY = 120 - minY;

  try {
    const res = await itonox.oneNote.createPage({
      siteUrl: section.siteUrl,
      sectionPath: section.sectionPath,
      title: note.title || "Untitled",
      newTextBoxes: newTextBoxes.map((b) => ({
        ...b,
        x: b.x + offsetX,
        y: b.y + offsetY,
      })),
      images: images.map((img) => ({
        ...img,
        x: img.x + offsetX,
        y: img.y + offsetY,
      })),
    });
    const managedTags = oneNoteTags(
      section.notebookName,
      section.groupPath,
      section.sectionName,
    );
    const stamped =
      note.kind === "canvas"
        ? stampSyncedElements(
            sourceElements,
            res.pageId,
            {},
            res,
            imageUnits.map((u) => ({
              ...u,
              x: u.x + offsetX,
              y: u.y + offsetY,
            })),
          )
        : { elements: note.elements, baselineText: {} };
    appendSyncLog(
      "success",
      `Uploaded "${note.title}" to ${section.notebookName} / ${section.sectionName}`,
    );
    return {
      ...note,
      elements: stamped.elements,
      tags: replaceOneNoteTags(note.tags, managedTags, note.oneNote),
      oneNote: {
        ...section,
        pageId: res.pageId,
        revision: res.revision ?? "",
        baselineText: stamped.baselineText,
        lastSyncedAt: Date.now(),
      },
    };
  } catch (err) {
    appendSyncLog(
      "error",
      `Upload "${note.title}" to ${section.sectionName}: ${errorMessage(err)}`,
    );
    throw err;
  }
}

export async function syncSingleNote(
  ctx: OneNoteSyncContext,
  onProgress: (label: string) => void,
): Promise<{ state?: OneNoteState; summary: string }> {
  const note = ctx.activeNote;
  if (!note?.oneNote) {
    throw new Error("This note is not linked to a OneNote page.");
  }
  const currentState = await itonox.oneNote.getState();
  if (!currentState.signedInWrite) {
    throw new Error("Enable OneNote write access in Settings first.");
  }
  const scene = ctx.getActiveScene();
  const diff = diffSceneForOneNote(
    note.oneNote.pageId,
    scene.elements,
    note.oneNote.baselineText,
  );
  const changeCount =
    diff.textEdits.length +
    diff.newTextBoxes.length +
    diff.fallbackElementIds.length;
  if (!changeCount) {
    const now = Date.now();
    ctx.onCommitNotes(
      ctx.getLatestNotes().map((n) =>
        n.id === note.id && n.oneNote
          ? { ...n, oneNote: { ...n.oneNote, lastSyncedAt: now } }
          : n,
      ),
    );
    const summary = `"${note.title}" is already up to date.`;
    appendSyncLog("info", summary);
    ctx.onStatusMessage(summary);
    ctx.onSynced?.();
    return { state: currentState, summary };
  }

  onProgress(`Syncing "${note.title}"…`);
  const pushedRes = await pushNoteToOneNote(
    note,
    scene.elements,
    scene.files,
    (els, files) => renderFallbackElementPng(els, files, scene.background),
    (req) => itonox.oneNote.pushSection(req),
  );
  const now = Date.now();
  ctx.onCommitNotes(
    ctx.getLatestNotes().map((n) =>
      n.id === note.id && n.oneNote
        ? {
            ...n,
            elements: pushedRes.stampedElements,
            oneNote: {
              ...n.oneNote,
              revision: pushedRes.revision ?? n.oneNote.revision,
              baselineText: pushedRes.nextBaselineText,
              lastSyncedAt: now,
            },
          }
        : n,
    ),
  );
  ctx.onReloadCanvas?.(note.id, true);
  const nextState = await itonox.oneNote.getState();
  const summary = `Synced "${note.title}" (${diff.textEdits.length} edits, ${diff.newTextBoxes.length} boxes, ${diff.fallbackElementIds.length} drawings).`;
  appendSyncLog("success", summary);
  ctx.onStatusMessage(summary);
  ctx.onSynced?.();
  return { state: nextState, summary };
}

/**
 * Uploads a linked canvas's unsynced edits to its OneNote page and records
 * the result on the note. The open note uses the live scene. Returns whether
 * anything was uploaded.
 */
async function pushLocalEdits(
  ctx: OneNoteSyncContext,
  note: Note,
  onProgress: (label: string) => void,
) {
  const link = note.oneNote!;
  const active = note.id === ctx.activeNote?.id;
  const scene = active
    ? ctx.getActiveScene()
    : { elements: note.elements, files: note.files, background: "#ffffff" };
  const diff = diffSceneForOneNote(link.pageId, scene.elements, link.baselineText);
  if (
    !diff.textEdits.length &&
    !diff.newTextBoxes.length &&
    !diff.fallbackElementIds.length
  ) {
    return false;
  }
  onProgress(`Uploading "${note.title || "Untitled"}"…`);
  const pushedRes = await pushNoteToOneNote(
    note,
    scene.elements,
    scene.files,
    (els, files) => renderFallbackElementPng(els, files, scene.background),
    (req) => itonox.oneNote.pushSection(req),
  );
  const pushedAt = Date.now();
  ctx.onCommitNotes(
    ctx.getLatestNotes().map((n) =>
      n.id === note.id && n.oneNote
        ? {
            ...n,
            elements: pushedRes.stampedElements,
            oneNote: {
              ...n.oneNote,
              revision: pushedRes.revision ?? n.oneNote.revision,
              baselineText: pushedRes.nextBaselineText,
              lastSyncedAt: pushedAt,
            },
          }
        : n,
    ),
  );
  if (active) ctx.onReloadCanvas?.(note.id, true);
  appendSyncLog(
    "success",
    `Uploaded "${note.title}" to ${pushedRes.name} (${diff.textEdits.length} edits, ${diff.newTextBoxes.length} boxes, ${diff.fallbackElementIds.length} drawings)`,
  );
  return true;
}

/**
 * With `force`, every section is downloaded again even when its eTag says it
 * is unchanged, so OneNote edits a stale eTag hid are found. Pages are still
 * matched by revision, so unchanged pages are left alone. With `pullOnly`,
 * local edits are not uploaded: OneNote changes are only downloaded.
 */
export async function runFullOneNoteSync(
  ctx: OneNoteSyncContext,
  onProgress: (label: string) => void,
  { force = false, pullOnly = false }: { force?: boolean; pullOnly?: boolean } = {},
): Promise<{ state?: OneNoteState; summary: string; firstError?: string }> {
  const currentState = await itonox.oneNote.getState();
  const errors: string[] = [];

  // Upload local edits of every linked canvas before pulling. Each upload
  // applies the edits onto the latest OneNote section, so OneNote ends up with
  // both sides' changes and the pull below brings them back without a
  // conflict. Only an edit that can't be applied (the same text changed on
  // both sides) still ends up as a conflict copy.
  let pushedCount = 0;
  if (pullOnly) {
    // Download only: local edits stay as they are and are not uploaded.
  } else if (!currentState.signedInWrite) {
    // Without write access nothing can be uploaded: report the notes that
    // have edits waiting rather than skipping them silently.
    const waiting = ctx.getLatestNotes().filter((n) => {
      if (n.kind !== "canvas" || !n.oneNote || n.oneNote.conflictOf) return false;
      const elements =
        n.id === ctx.activeNote?.id ? ctx.getActiveScene().elements : n.elements;
      const diff = diffSceneForOneNote(n.oneNote.pageId, elements, n.oneNote.baselineText);
      return (
        diff.textEdits.length > 0 ||
        diff.newTextBoxes.length > 0 ||
        diff.fallbackElementIds.length > 0
      );
    });
    if (waiting.length) {
      const msg = `${waiting.length} ${waiting.length === 1 ? "note has" : "notes have"} edits that weren't uploaded: enable OneNote write access in Settings.`;
      errors.push(msg);
      appendSyncLog("error", msg);
    }
  } else {
    const linked = ctx
      .getLatestNotes()
      .filter((n) => n.kind === "canvas" && n.oneNote && !n.oneNote.conflictOf);
    const hasConflictCopy = new Set(
      ctx
        .getLatestNotes()
        .flatMap((n) => (n.oneNote?.conflictOf ? [n.oneNote.conflictOf] : [])),
    );
    for (const candidate of linked) {
      // A conflict the user is still resolving: leave both copies alone.
      if (hasConflictCopy.has(candidate.id)) continue;
      try {
        if (await pushLocalEdits(ctx, candidate, onProgress)) pushedCount++;
      } catch (err) {
        const msg = `Upload note "${candidate.title || "Untitled"}" (${candidate.oneNote!.notebookName} › ${candidate.oneNote!.sectionName}): ${errorMessage(err)}`;
        errors.push(msg);
        appendSyncLog("error", msg);
      }
    }
  }

  onProgress("Listing OneNote sections…");
  const listed = await itonox.oneNote.listSyncSections();
  for (const err of listed.errors) {
    appendSyncLog("error", err);
  }
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  let conflicts = 0;
  errors.push(...listed.errors);
  let latestState: OneNoteState | undefined;

  for (let i = 0; i < listed.sections.length; i++) {
    const meta = listed.sections[i]!;
    onProgress(`Syncing ${i + 1}/${listed.sections.length}: ${meta.sectionName}…`);
    try {
      const downloaded = await itonox.oneNote.downloadSection(meta, { force });
      if (downloaded.status === "unchanged") {
        skipped++;
        continue;
      }
      const before = ctx.getLatestNotes();
      const merged = await mergeDownloadedSection(before, downloaded.section);
      ctx.onCommitNotes(merged.notes);
      const activeId = ctx.activeNote?.id;
      if (
        activeId &&
        merged.notes.find((n) => n.id === activeId) !==
          before.find((n) => n.id === activeId)
      ) {
        ctx.onReloadCanvas?.(activeId);
      }
      imported += merged.imported;
      updated += merged.updated;
      conflicts += merged.conflicts;
      if (merged.imported || merged.updated || merged.conflicts) {
        appendSyncLog(
          "info",
          `${meta.notebookName} / ${meta.sectionName}: ${merged.imported} new, ${merged.updated} updated${merged.conflicts ? `, ${merged.conflicts} conflicts` : ""}`,
        );
      }
      if (downloaded.section.eTag) {
        latestState = await itonox.oneNote.ackSections({
          [downloaded.section.sectionPath]: downloaded.section.eTag,
        });
      }
    } catch (err) {
      const msg = `Download section "${meta.notebookName} › ${meta.sectionName}": ${errorMessage(err)}`;
      errors.push(msg);
      appendSyncLog("error", msg);
    }
  }

  if (!latestState) {
    latestState = await itonox.oneNote.ackSections({});
  }

  const pushedPart = pushedCount
    ? `uploaded ${pushedCount} ${pushedCount === 1 ? "note" : "notes"}, `
    : "";
  const conflictPart = conflicts ? `, ${conflicts} conflicts` : "";
  const summary = `OneNote ${pullOnly ? "pulled" : force ? "force synced" : "synced"}: ${pushedPart}${imported} new, ${updated} updated${conflictPart} (${skipped} unchanged).`;
  appendSyncLog(errors.length ? "error" : "success", summary);
  ctx.onStatusMessage(summary);
  ctx.onSynced?.();
  return { state: latestState, summary, firstError: errors[0] };
}
