/**
 * OneNote sync actions without UI: uploading a note to a section, syncing
 * the open note or every selected notebook, and the persisted sync log.
 * The Solid panels in OneNotePanel.tsx and the app store call these.
 */
import { z } from "zod";
import { createSignal } from "solid-js";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { diffSceneForOneNote } from "./format/sync-diff";
import type { ActiveScene } from "@nox/core/scene";
import {
  conflictOf,
  isConflictCopy,
  isKind,
  noteTitle,
  type Note,
  type NoteOf,
} from "@nox/core/notes";
import { prop, withProp } from "@nox/core/properties";
import {
  bytesToBase64,
  groupFallbackElements,
  markOneNoteNotesReadOnly,
  mergeDownloadedSection,
  oneNotePageOffset,
  pushNoteToOneNote,
  stampSyncedElements,
  svgToHighDpiPng,
} from "@nox/ext-onenote/sync";
import type {
  OneNoteLink,
  OneNotePushImage,
  OneNotePushRequest,
  OneNoteSectionTarget,
  OneNoteState,
  SyncSectionMeta,
} from "@nox/ext-onenote/types";

export interface OneNoteSyncContext {
  getLatestNotes: () => Note[];
  activeNote?: Note;
  getActiveScene: () => ActiveScene;
  onCommitNotes: (notes: Note[]) => void;
  saved?: () => Promise<boolean>;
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

import { readPreference, writePreference } from "@nox/core/preferences";
import { oneNoteApi } from "./client";

const SYNC_LOG_KEY = "oneNoteSyncLog";
const MAX_SYNC_LOGS = 40;

function loadSyncLog(): SyncLogEntry[] {
  const entry = z.object({
    id: z.string(), at: z.number(), level: z.enum(["info", "success", "error"]), message: z.string(),
  });
  return z.array(entry).safeParse(readPreference(SYNC_LOG_KEY)).data?.slice(0, MAX_SYNC_LOGS) ?? [];
}

/** Keep empty sections available as drop targets after a sync. */
export const [listedSections, setListedSections] = createSignal<readonly OneNoteSectionTarget[]>([]);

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
  writePreference(SYNC_LOG_KEY, next);
}

export function clearSyncLog() {
  setSyncLog([]);
  writePreference(SYNC_LOG_KEY, undefined);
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

function isAccessDeniedError(error: unknown): boolean {
  return /\bHTTP (?:401|403)\b/.test(errorMessage(error));
}

function applyReadOnlyToNotes(
  ctx: OneNoteSyncContext,
  match: (link: OneNoteLink) => boolean,
): number {
  const before = ctx.getLatestNotes();
  const { notes: next, changed } = markOneNoteNotesReadOnly(before, match);
  if (!changed) return 0;
  ctx.onCommitNotes(next);
  const activeId = ctx.activeNote?.id;
  if (
    activeId &&
    next.find((n) => n.id === activeId) !== before.find((n) => n.id === activeId)
  ) {
    ctx.onReloadCanvas?.(activeId);
  }
  return changed;
}

export { formatLastSync } from "@nox/ui/time";

async function renderFallbackElementPng(
  fallbackElements: readonly ExcalidrawElement[],
  files: BinaryFiles,
  background: string,
) {
  const exportPadding = 4;
  const { exportToSvg } = await import("@excalidraw/excalidraw");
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

export function pushOneNoteScene(note: Note, scene: ActiveScene) {
  return pushNoteToOneNote(
    note,
    scene.elements,
    scene.files,
    (elements, files) =>
      renderFallbackElementPng(elements, files, scene.background),
    (request) => oneNoteApi.invoke("push", request),
  );
}

export function applyOneNotePush(
  note: Note,
  result: Awaited<ReturnType<typeof pushOneNoteScene>>,
  lastSyncedAt: number,
  source?: ActiveScene["elements"],
): Note {
  const link = prop(note, "onenote:link");
  if (!link) return note;
  const updated = withProp(note, "onenote:link", {
    ...link,
    revision: result.revision ?? link.revision,
    baselineText: result.nextBaselineText,
    lastSyncedAt,
  });
  if (isKind(updated, "canvas")) {
    // An upload may finish after another edit. Preserve the current scene and
    // stamp only elements that still match the uploaded version.
    if (source && source !== updated.elements) {
      const before = new Map(source.map(el => [el.id, el]));
      const stamped = new Map(result.stampedElements.map(el => [el.id, el]));
      const current: NoteOf<"canvas"> = { ...updated, elements: updated.elements.map(el => {
        const original = before.get(el.id);
        return original && original.version === el.version && original.versionNonce === el.versionNonce
          ? stamped.get(el.id) ?? el : el;
      }) };
      return current;
    }
    const next: NoteOf<"canvas"> = { ...updated, elements: result.stampedElements };
    return next;
  }
  return updated;
}

/**
 * Create a new page in the target OneNote section for `note`, uploading any
 * existing canvas text boxes / 3x High-DPI drawings (or markdown lines) and
 * returning the note linked to that OneNote page.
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
  const newTextBoxes: OneNotePushRequest["newTextBoxes"] = [];
  const images: OneNotePushImage[] = [];
  const imageUnits: Array<{
    unitKey: string;
    elementIds: string[];
    x: number;
    y: number;
  }> = [];
  const sourceElements = isKind(note, "canvas")
    ? scene?.elements ?? note.elements
    : [];

  if (isKind(note, "canvas")) {
    const elements = sourceElements;
    const files = scene?.files ?? note.files;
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
  } else if (isKind(note, "markdown") && note.text.trim()) {
    newTextBoxes.push({
      id: "md-body",
      text: note.text,
      x: 48,
      y: 120,
      width: 600,
      markdown: true,
    });
  }

  const { offsetX, offsetY } = oneNotePageOffset(newTextBoxes, images);
  const title = noteTitle(note);

  try {
    const res = await oneNoteApi.invoke("create-page", {
      siteUrl: section.siteUrl,
      sectionPath: section.sectionPath,
      title: title || "Untitled",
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
    const stamped = isKind(note, "canvas")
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
      : undefined;
    appendSyncLog(
      "success",
      `Uploaded "${title}" to ${section.notebookName} / ${section.sectionName}`,
    );
    const linked = withProp(note, "onenote:link", {
      ...section,
      pageId: res.pageId,
      revision: res.revision ?? "",
      baselineText: stamped?.baselineText ?? {},
      lastSyncedAt: Date.now(),
    });
    if (stamped && isKind(linked, "canvas")) {
      const next: NoteOf<"canvas"> = { ...linked, elements: stamped.elements };
      return next;
    }
    return linked;
  } catch (err) {
    appendSyncLog(
      "error",
      `Upload "${title}" to ${section.sectionName}: ${errorMessage(err)}`,
    );
    throw err;
  }
}

export async function syncSingleNote(
  ctx: OneNoteSyncContext,
  onProgress: (label: string) => void,
): Promise<{ state?: OneNoteState; summary: string }> {
  const note = ctx.activeNote;
  const link = note ? prop(note, "onenote:link") : undefined;
  if (!note || !link) {
    throw new Error("This note is not linked to a OneNote page.");
  }
  const title = noteTitle(note);
  const currentState = await oneNoteApi.invoke("state");
  if (ctx.activeNote?.id !== note.id) throw new Error("The open note changed. Retry sync.");
  if (!currentState.signedInWrite) {
    throw new Error("Enable OneNote write access in Settings first.");
  }
  const scene = ctx.getActiveScene();
  const diff = diffSceneForOneNote(
    link.pageId,
    scene.elements,
    link.baselineText,
  );
  const changeCount =
    diff.textEdits.length +
    diff.newTextBoxes.length +
    diff.fallbackElementIds.length;
  if (!changeCount) {
    const now = Date.now();
    ctx.onCommitNotes(
      ctx.getLatestNotes().map((n) => {
        const nLink = n.id === note.id ? prop(n, "onenote:link") : undefined;
        return nLink
          ? withProp(n, "onenote:link", { ...nLink, lastSyncedAt: now })
          : n;
      }),
    );
    const summary = `"${title}" is already up to date.`;
    appendSyncLog("info", summary);
    ctx.onStatusMessage(summary);
    ctx.onSynced?.();
    return { state: currentState, summary };
  }

  onProgress(`Syncing "${title}"…`);
  let pushedRes;
  try {
    pushedRes = await pushOneNoteScene(note, scene);
  } catch (err) {
    if (isAccessDeniedError(err)) {
      applyReadOnlyToNotes(ctx, (l) => l.sectionPath === link.sectionPath);
    }
    throw err;
  }
  const now = Date.now();
  ctx.onCommitNotes(
    ctx.getLatestNotes().map((n) =>
      n.id === note.id ? applyOneNotePush(n, pushedRes, now, scene.elements) : n,
    ),
  );
  ctx.onReloadCanvas?.(note.id, true);
  const nextState = await oneNoteApi.invoke("state");
  const summary = `Synced "${title}" (${diff.textEdits.length} edits, ${diff.newTextBoxes.length} boxes, ${diff.fallbackElementIds.length} drawings).`;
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
  const link = prop(note, "onenote:link")!;
  const active = note.id === ctx.activeNote?.id;
  const scene = active
    ? ctx.getActiveScene()
    : isKind(note, "canvas")
      ? { elements: note.elements, files: note.files, background: "#ffffff" }
      : { elements: [], files: {}, background: "#ffffff" };
  const diff = diffSceneForOneNote(link.pageId, scene.elements, link.baselineText);
  if (
    !diff.textEdits.length &&
    !diff.newTextBoxes.length &&
    !diff.fallbackElementIds.length
  ) {
    return false;
  }
  const title = noteTitle(note);
  onProgress(`Uploading "${title || "Untitled"}"…`);
  const pushedRes = await pushOneNoteScene(note, scene);
  const pushedAt = Date.now();
  ctx.onCommitNotes(
    ctx.getLatestNotes().map((n) =>
      n.id === note.id ? applyOneNotePush(n, pushedRes, pushedAt, scene.elements) : n,
    ),
  );
  if (active) ctx.onReloadCanvas?.(note.id, true);
  appendSyncLog(
    "success",
    `Uploaded "${title}" to ${pushedRes.name} (${diff.textEdits.length} edits, ${diff.newTextBoxes.length} boxes, ${diff.fallbackElementIds.length} drawings)`,
  );
  return true;
}

function uploadCandidates(ctx: OneNoteSyncContext, state: OneNoteState) {
  const notes = ctx.getLatestNotes();
  const conflicts = new Set(notes.map(n => conflictOf(n)?.of));
  return notes.filter(n => {
    const link = prop(n, "onenote:link");
    return isKind(n, "canvas") && link && state.selectedNotebookIds.includes(link.notebookId)
      && n.properties?.["read-only"] !== true
      && !isConflictCopy(n) && !conflicts.has(n.id);
  });
}

export async function pushSavedNotes(
  ctx: OneNoteSyncContext, state: OneNoteState, ids: ReadonlySet<string>,
  progress: (label: string) => void,
) {
  if (!state.signedInWrite) return;
  let count = 0;
  for (const candidate of uploadCandidates(ctx, state)) {
    if (!ids.has(candidate.id)) continue;
    const latest = ctx.getLatestNotes().find(n => n.id === candidate.id);
    if (latest !== candidate) continue;
    if (await pushLocalEdits(ctx, candidate, progress)) count++;
  }
  if (count) {
    ctx.onSynced?.();
    ctx.onStatusMessage(`OneNote uploaded changes to ${count} ${count === 1 ? "page" : "pages"}.`);
  }
}

/**
 * Downloads and merges a list of OneNote sections into the local library,
 * acknowledging each downloaded section's eTag once saved locally.
 */
export async function pullOneNoteSections(
  ctx: OneNoteSyncContext,
  sections: readonly SyncSectionMeta[],
  onProgress: (label: string) => void,
  { force = false }: { force?: boolean } = {},
): Promise<{
  state?: OneNoteState;
  imported: number;
  updated: number;
  skipped: number;
  conflicts: number;
  errors: string[];
}> {
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  let conflicts = 0;
  const errors: string[] = [];
  let latestState: OneNoteState | undefined;

  for (let i = 0; i < sections.length; i++) {
    const meta = sections[i]!;
    onProgress(`Syncing ${i + 1}/${sections.length}: ${meta.sectionName}…`);
    try {
      const downloaded = await oneNoteApi.invoke("download-section", meta, { force });
      if (downloaded.status === "no-access") {
        applyReadOnlyToNotes(ctx, (link) => link.sectionPath === meta.sectionPath);
        const msg = `Download section "${meta.notebookName} › ${meta.sectionName}": ${downloaded.error}`;
        errors.push(msg);
        appendSyncLog("error", msg);
        continue;
      }
      if (downloaded.status === "unchanged") {
        if (downloaded.readOnly) {
          applyReadOnlyToNotes(ctx, (link) => link.sectionPath === meta.sectionPath);
        }
        skipped++;
        continue;
      }
      if (ctx.activeNote) ctx.getActiveScene(); // Flush pending canvas edits before merging.
      const before = ctx.getLatestNotes();
      const merged = await mergeDownloadedSection(before, downloaded.section);
      if (ctx.activeNote) ctx.getActiveScene();
      const latest = ctx.getLatestNotes();
      if (latest.length !== before.length || latest.some((note, idx) => note !== before[idx])) {
        throw new Error("Local notes changed during download. Sync again to retry this section.");
      }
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
      if (ctx.saved && !(await ctx.saved())) {
        throw new Error("Local save failed. Retry sync to download this section again.");
      }
      if (downloaded.section.eTag) {
        latestState = await oneNoteApi.invoke("ack", {
          [downloaded.section.sectionPath]: downloaded.section.eTag,
        });
      }
    } catch (err) {
      const msg = `Download section "${meta.notebookName} › ${meta.sectionName}": ${errorMessage(err)}`;
      errors.push(msg);
      appendSyncLog("error", msg);
    }
  }

  return { state: latestState, imported, updated, skipped, conflicts, errors };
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
  const currentState = await oneNoteApi.invoke("state");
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
    const waiting = uploadCandidates(ctx, currentState).filter((n) => {
      const link = prop(n, "onenote:link");
      if (!isKind(n, "canvas") || !link || isConflictCopy(n)) return false;
      const elements =
        n.id === ctx.activeNote?.id ? ctx.getActiveScene().elements : n.elements;
      const diff = diffSceneForOneNote(link.pageId, elements, link.baselineText);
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
    const linked = uploadCandidates(ctx, currentState);
    for (const candidate of linked) {
      const latest = ctx.getLatestNotes().find(n => n.id === candidate.id);
      if (!latest || prop(latest, "onenote:link") !== prop(candidate, "onenote:link")) continue;
      try {
        if (await pushLocalEdits(ctx, latest, onProgress)) pushedCount++;
      } catch (err) {
        const link = prop(candidate, "onenote:link")!;
        if (isAccessDeniedError(err)) {
          applyReadOnlyToNotes(ctx, (l) => l.sectionPath === link.sectionPath);
        }
        const msg = `Upload note "${noteTitle(candidate) || "Untitled"}" (${link.notebookName} › ${link.sectionName}): ${errorMessage(err)}`;
        errors.push(msg);
        appendSyncLog("error", msg);
      }
    }
  }

  onProgress("Listing OneNote sections…");
  const listed = await oneNoteApi.invoke("list-sections");
  setListedSections(listed.sections);
  if (listed.inaccessibleNotebookIds?.length) {
    const inaccessible = new Set(listed.inaccessibleNotebookIds);
    applyReadOnlyToNotes(ctx, (link) => inaccessible.has(link.notebookId));
  }
  for (const err of listed.errors) {
    appendSyncLog("error", err);
  }
  errors.push(...listed.errors);

  const pulled = await pullOneNoteSections(ctx, listed.sections, onProgress, { force });
  errors.push(...pulled.errors);
  const latestState = pulled.state ?? (await oneNoteApi.invoke("ack", {}));

  const pushedPart = pushedCount
    ? `uploaded ${pushedCount} ${pushedCount === 1 ? "note" : "notes"}, `
    : "";
  const conflictPart = pulled.conflicts ? `, ${pulled.conflicts} conflicts` : "";
  const summary = `OneNote ${pullOnly ? "pulled" : force ? "force synced" : "synced"}: ${pushedPart}${pulled.imported} new, ${pulled.updated} updated${conflictPart} (${pulled.skipped} unchanged).`;
  appendSyncLog(errors.length ? "error" : "success", summary);
  ctx.onStatusMessage(summary);
  ctx.onSynced?.();
  return { state: latestState, summary, firstError: errors[0] };
}
