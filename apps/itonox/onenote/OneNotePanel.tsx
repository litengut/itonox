import { useEffect, useMemo, useRef, useState } from "react";
import { exportToSvg } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { diffSceneForOneNote } from "@itonox/onenote";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  EyeOff,
  GitBranch,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { Alert, AlertDescription } from "../src/components/ui/alert";
import { Button } from "../src/components/ui/button";
import { Input } from "../src/components/ui/input";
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
  onStatusMessage: (message: string) => void;
  onSynced?: () => void;
}

interface SyncSettingsPageProps extends OneNoteSyncContext {
  autoSync?: boolean;
  appearance: "light" | "dark";
  shortcutHint: string;
  onSetAppearance: (appearance: "light" | "dark") => void;
  hiddenOverviewTags: string[];
  onSetHiddenOverviewTags: (tags: string[]) => void;
  onClose: () => void;
  onOpenGitSettings: () => void;
  onSyncGit: () => void;
}

interface OneNoteSyncFooterProps extends OneNoteSyncContext {
  syncVersion: number;
  settingsOpen: boolean;
  shortcutHint: string;
  onToggleSettings: () => void;
}

type SyncLogEntry = {
  id: string;
  at: number;
  level: "info" | "success" | "error";
  message: string;
};

const SYNC_LOG_KEY = "itonox-onenote-sync-log";
const MAX_SYNC_LOGS = 40;
const syncLogListeners = new Set<() => void>();

function loadSyncLog(): SyncLogEntry[] {
  try {
    const raw = window.localStorage.getItem(SYNC_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_SYNC_LOGS) : [];
  } catch {
    return [];
  }
}

let syncLogStore: SyncLogEntry[] =
  typeof window !== "undefined" ? loadSyncLog() : [];

function appendSyncLog(level: SyncLogEntry["level"], message: string) {
  const entry: SyncLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: Date.now(),
    level,
    message,
  };
  syncLogStore = [entry, ...syncLogStore].slice(0, MAX_SYNC_LOGS);
  try {
    window.localStorage.setItem(SYNC_LOG_KEY, JSON.stringify(syncLogStore));
  } catch {}
  for (const listener of syncLogListeners) listener();
}

function clearSyncLog() {
  syncLogStore = [];
  try {
    window.localStorage.removeItem(SYNC_LOG_KEY);
  } catch {}
  for (const listener of syncLogListeners) listener();
}

function useSyncLog(): SyncLogEntry[] {
  const [entries, setEntries] = useState<SyncLogEntry[]>(() => syncLogStore);
  useEffect(() => {
    const update = () => setEntries(syncLogStore);
    syncLogListeners.add(update);
    return () => {
      syncLogListeners.delete(update);
    };
  }, []);
  return entries;
}

function formatLogTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function errorMessage(error: unknown): string {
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

async function renderFallbackElementPng(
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
    const res = await window.itonox.oneNote.createPage({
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

async function syncSingleNote(
  ctx: OneNoteSyncContext,
  onProgress: (label: string) => void,
): Promise<{ state?: OneNoteState; summary: string }> {
  const note = ctx.activeNote;
  if (!note?.oneNote) {
    throw new Error("This note is not linked to a OneNote page.");
  }
  const currentState = await window.itonox.oneNote.getState();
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
    (req) => window.itonox.oneNote.pushSection(req),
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
  const nextState = await window.itonox.oneNote.getState();
  const summary = `Synced "${note.title}" (${diff.textEdits.length} edits, ${diff.newTextBoxes.length} boxes, ${diff.fallbackElementIds.length} drawings).`;
  appendSyncLog("success", summary);
  ctx.onStatusMessage(summary);
  ctx.onSynced?.();
  return { state: nextState, summary };
}

async function runFullOneNoteSync(
  ctx: OneNoteSyncContext,
  onProgress: (label: string) => void,
): Promise<{ state?: OneNoteState; summary: string; firstError?: string }> {
  let pushed = false;
  const currentState = await window.itonox.oneNote.getState();

  // Push local edits on the active OneNote note first (overwriting in place).
  if (
    currentState.signedInWrite &&
    ctx.activeNote?.oneNote &&
    ctx.activeNote.kind === "canvas"
  ) {
    const scene = ctx.getActiveScene();
    const diff = diffSceneForOneNote(
      ctx.activeNote.oneNote.pageId,
      scene.elements,
      ctx.activeNote.oneNote.baselineText,
    );
    if (
      diff.textEdits.length ||
      diff.newTextBoxes.length ||
      diff.fallbackElementIds.length
    ) {
      onProgress(`Uploading ${ctx.activeNote.oneNote.sectionName}…`);
      const pushedRes = await pushNoteToOneNote(
        ctx.activeNote,
        scene.elements,
        scene.files,
        (els, files) => renderFallbackElementPng(els, files, scene.background),
        (req) => window.itonox.oneNote.pushSection(req),
      );
      pushed = true;
      const pushedAt = Date.now();
      ctx.onCommitNotes(
        ctx.getLatestNotes().map((n) =>
          n.id === ctx.activeNote!.id && n.oneNote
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
      appendSyncLog(
        "success",
        `Uploaded ${pushedRes.name} (${diff.textEdits.length} edits, ${diff.newTextBoxes.length} boxes, ${diff.fallbackElementIds.length} drawings)`,
      );
    }
  }

  onProgress("Listing OneNote sections…");
  const listed = await window.itonox.oneNote.listSyncSections();
  for (const err of listed.errors) {
    appendSyncLog("error", err);
  }
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  let conflicts = 0;
  const errors = [...listed.errors];
  let latestState: OneNoteState | undefined;

  for (let i = 0; i < listed.sections.length; i++) {
    const meta = listed.sections[i]!;
    onProgress(`Syncing ${i + 1}/${listed.sections.length}: ${meta.sectionName}…`);
    try {
      const downloaded = await window.itonox.oneNote.downloadSection(meta);
      if (downloaded.status === "unchanged") {
        skipped++;
        continue;
      }
      const merged = await mergeDownloadedSection(
        ctx.getLatestNotes(),
        downloaded.section,
      );
      ctx.onCommitNotes(merged.notes);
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
        latestState = await window.itonox.oneNote.ackSections({
          [downloaded.section.sectionPath]: downloaded.section.eTag,
        });
      }
    } catch (err) {
      const msg = `${meta.sectionName}: ${errorMessage(err)}`;
      errors.push(msg);
      appendSyncLog("error", msg);
    }
  }

  if (!latestState) {
    latestState = await window.itonox.oneNote.ackSections({});
  }

  const pushedPart = pushed ? "uploaded changes, " : "";
  const conflictPart = conflicts ? `, ${conflicts} conflicts` : "";
  const summary = `OneNote synced: ${pushedPart}${imported} new, ${updated} updated${conflictPart} (${skipped} unchanged).`;
  appendSyncLog(errors.length ? "error" : "success", summary);
  ctx.onStatusMessage(summary);
  ctx.onSynced?.();
  return { state: latestState, summary, firstError: errors[0] };
}

export function OneNoteConflictBanner({
  note,
  notes,
  getActiveScene,
  onOpenNote,
  onCommitNotes,
  onStatusMessage,
  onSynced,
}: {
  note: Note;
  notes: readonly Note[];
  getActiveScene: OneNoteSyncContext["getActiveScene"];
  onOpenNote: (id: string) => void;
  onCommitNotes: (notes: Note[]) => void;
  onStatusMessage: (message: string) => void;
  onSynced: () => void;
}) {
  const [busy, setBusy] = useState(false);

  const isConflictCopy = !!note.tags?.includes("onenote-conflict");
  const counterpart = isConflictCopy
    ? notes.find(
        (n) =>
          n.id !== note.id &&
          !n.tags?.includes("onenote-conflict") &&
          (n.id === note.oneNote?.conflictOf ||
            (note.oneNote?.pageId && n.oneNote?.pageId === note.oneNote.pageId)),
      )
    : notes.find(
        (n) =>
          n.id !== note.id &&
          n.tags?.includes("onenote-conflict") &&
          (n.oneNote?.conflictOf === note.id ||
            (note.oneNote?.pageId && n.oneNote?.pageId === note.oneNote.pageId)),
      );

  if (!isConflictCopy && !counterpart) return null;

  const localNote = isConflictCopy ? counterpart : note;
  const remoteNote = isConflictCopy ? note : counterpart;
  const summary =
    remoteNote?.oneNote?.conflictSummary ??
    "This page changed in OneNote while you also had unsynced local edits.";

  function useRemoteVersion() {
    if (!remoteNote) return;
    const cleanTitle = remoteNote.title.replace(/\s*\(OneNote conflict\)$/i, "");
    const cleanTags = (remoteNote.tags ?? []).filter(
      (t) => t !== "onenote-conflict",
    );
    const cleanLink = remoteNote.oneNote
      ? {
          ...remoteNote.oneNote,
          conflictOf: undefined,
          conflictSummary: undefined,
          lastSyncedAt: Date.now(),
        }
      : undefined;

    if (localNote) {
      const updated = notes
        .filter((n) => n.id !== remoteNote.id)
        .map((n) =>
          n.id === localNote.id
            ? {
                ...n,
                title: cleanTitle,
                elements: remoteNote.elements,
                files: remoteNote.files,
                tags: cleanTags,
                updated: Date.now(),
                oneNote: cleanLink,
              }
            : n,
        );
      onCommitNotes(updated);
      onOpenNote(localNote.id);
    } else {
      const updated = notes.map((n) =>
        n.id === remoteNote.id
          ? {
              ...n,
              title: cleanTitle,
              tags: cleanTags,
              oneNote: cleanLink,
            }
          : n,
      );
      onCommitNotes(updated);
    }
    appendSyncLog("success", `Resolved conflict for "${cleanTitle}" (kept OneNote version).`);
    onStatusMessage(`Resolved conflict: using OneNote version of "${cleanTitle}".`);
    onSynced();
  }

  async function keepLocalAndPush() {
    if (!localNote?.oneNote || busy) return;
    setBusy(true);
    try {
      const scene =
        note.id === localNote.id
          ? getActiveScene()
          : {
              elements: localNote.elements,
              files: localNote.files,
              background: "#ffffff",
            };
      const pushed = await pushNoteToOneNote(
        localNote,
        scene.elements,
        scene.files,
        (els, files) => renderFallbackElementPng(els, files, scene.background),
        (req) => window.itonox.oneNote.pushSection(req),
      );
      const updated = notes
        .filter((n) => n.id !== remoteNote?.id)
        .map((n) =>
          n.id === localNote.id && n.oneNote
            ? {
                ...n,
                elements: pushed.stampedElements,
                oneNote: {
                  ...n.oneNote,
                  revision: pushed.revision ?? n.oneNote.revision,
                  baselineText: pushed.nextBaselineText,
                  lastSyncedAt: Date.now(),
                },
              }
            : n,
        );
      onCommitNotes(updated);
      onOpenNote(localNote.id);
      appendSyncLog(
        "success",
        `Resolved conflict for "${localNote.title}" (kept local version & overwrote OneNote).`,
      );
      onStatusMessage(
        `Resolved conflict: kept local "${localNote.title}" and updated OneNote.`,
      );
      onSynced();
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", `Conflict resolution failed: ${msg}`);
      onStatusMessage(msg);
    } finally {
      setBusy(false);
    }
  }

  function keepBoth() {
    if (!remoteNote) return;
    const updated = notes.map((n) =>
      n.id === remoteNote.id
        ? {
            ...n,
            title: n.title.replace(/\s*\(OneNote conflict\)$/i, " (Copy)"),
            tags: (n.tags ?? []).filter((t) => t !== "onenote-conflict"),
            oneNote: undefined,
          }
        : n,
    );
    onCommitNotes(updated);
    appendSyncLog("info", `Kept both versions of "${localNote?.title ?? remoteNote.title}".`);
    onStatusMessage("Kept both notes as separate copies.");
    onSynced();
  }

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs"
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <AlertTriangle
          size={15}
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-amber-500"
        />
        <div className="min-w-0">
          <div className="font-medium text-foreground">
            {isConflictCopy
              ? "OneNote conflict copy (remote version)"
              : "OneNote conflict detected (your local version)"}
          </div>
          <p className="m-0 text-muted-foreground">{summary}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {counterpart && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={() => onOpenNote(counterpart.id)}
          >
            {isConflictCopy ? "View local version" : "View OneNote version"}
          </Button>
        )}
        {localNote?.oneNote && (
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={busy}
            onClick={() => void keepLocalAndPush()}
          >
            Keep local &amp; overwrite OneNote
          </Button>
        )}
        {remoteNote && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={useRemoteVersion}
          >
            Use OneNote version
          </Button>
        )}
        {remoteNote && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={keepBoth}
          >
            Keep both
          </Button>
        )}
      </div>
    </div>
  );
}

export function OneNoteSyncFooter({
  syncVersion,
  settingsOpen,
  shortcutHint,
  onToggleSettings,
  ...ctx
}: OneNoteSyncFooterProps) {
  const [state, setState] = useState<OneNoteState>();
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const entries = useSyncLog();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.itonox.oneNote
      .getState()
      .then((loaded) => setState(loaded))
      .catch(() => {});
  }, [syncVersion]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!logOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setLogOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLogOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [logOpen]);

  async function runSyncAll() {
    if (busyLabel) return;
    const latest = await window.itonox.oneNote.getState().catch(() => state);
    if (!latest?.signedInRead || !latest.selectedNotebookIds.length) {
      setLogOpen(false);
      if (!settingsOpen) onToggleSettings();
      return;
    }
    setBusyLabel("Syncing all…");
    try {
      const res = await runFullOneNoteSync(ctx, (label) => setBusyLabel(label));
      if (res.state) setState(res.state);
      setNow(Date.now());
      if (res.firstError) ctx.onStatusMessage(res.firstError);
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", msg);
      ctx.onStatusMessage(msg);
    } finally {
      setBusyLabel(null);
    }
  }

  async function runSyncCurrentNote() {
    if (busyLabel || !ctx.activeNote?.oneNote) return;
    setBusyLabel(`Syncing "${ctx.activeNote.title}"…`);
    try {
      const res = await syncSingleNote(ctx, (label) => setBusyLabel(label));
      if (res.state) setState(res.state);
      setNow(Date.now());
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", msg);
      ctx.onStatusMessage(msg);
    } finally {
      setBusyLabel(null);
    }
  }

  const activeOneNote = ctx.activeNote?.oneNote;
  const activeUnsyncedCount = useMemo(() => {
    if (!ctx.activeNote?.oneNote || ctx.activeNote.kind !== "canvas") return 0;
    const { elements } = ctx.getActiveScene();
    const diff = diffSceneForOneNote(
      ctx.activeNote.oneNote.pageId,
      elements,
      ctx.activeNote.oneNote.baselineText,
    );
    return (
      diff.textEdits.length +
      diff.newTextBoxes.length +
      diff.fallbackElementIds.length
    );
  }, [ctx.activeNote, ctx.activeNote?.updated, now, syncVersion]);

  const hasUnsyncedChanges =
    !!activeOneNote &&
    (activeUnsyncedCount > 0 ||
      (!!activeOneNote.lastSyncedAt &&
        ctx.activeNote!.updated > activeOneNote.lastSyncedAt + 1000));

  const lastSyncTimestamp = ctx.activeNote
    ? activeOneNote?.lastSyncedAt
    : state?.lastSyncedAt;

  const label = busyLabel
    ? busyLabel
    : ctx.activeNote
      ? !activeOneNote
        ? "Local note"
        : hasUnsyncedChanges
          ? `Unsynced · ${formatLastSync(activeOneNote.lastSyncedAt, now)}`
          : formatLastSync(activeOneNote.lastSyncedAt, now)
      : formatLastSync(state?.lastSyncedAt, now);

  const connected = !!state?.signedInRead;

  return (
    <div
      ref={containerRef}
      className="relative flex shrink-0 items-center gap-1 border-t border-sidebar-border px-2.5 py-2"
      aria-label="Sync status"
    >
      {logOpen && (
        <div
          role="dialog"
          aria-label="Sync log"
          className="absolute right-2 bottom-full left-2 z-40 mb-2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
            <span className="text-xs font-medium">Sync</span>
            <div className="flex items-center gap-1">
              {entries.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={clearSyncLog}
                  className="h-6 px-1.5 text-[11px] text-muted-foreground"
                >
                  Clear
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Close sync log"
                onClick={() => setLogOpen(false)}
                className="size-6 text-muted-foreground"
              >
                <X size={12} aria-hidden="true" />
              </Button>
            </div>
          </div>

          {/* Distinct actions: Sync this note vs Sync everything */}
          <div className="flex flex-col gap-1.5 border-b border-border bg-muted/20 p-2">
            {activeOneNote && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-background/60 px-2.5 py-1.5">
                <div className="min-w-0 text-[11px]">
                  <div className="truncate font-medium text-foreground">
                    {ctx.activeNote!.title}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    {hasUnsyncedChanges && (
                      <span className="inline-flex items-center gap-1 text-amber-500">
                        <span className="size-1.5 rounded-full bg-amber-500" />
                        Unsynced changes
                      </span>
                    )}
                    <span>{formatLastSync(lastSyncTimestamp, now)}</span>
                  </div>
                </div>
                <Button
                  type="button"
                  variant={hasUnsyncedChanges ? "default" : "outline"}
                  size="xs"
                  disabled={!!busyLabel || !state?.signedInWrite}
                  onClick={() => void runSyncCurrentNote()}
                  className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                >
                  <RefreshCw
                    size={11}
                    aria-hidden="true"
                    className={busyLabel ? "animate-spin" : undefined}
                  />
                  Sync this note
                </Button>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={!!busyLabel}
              onClick={() => void runSyncAll()}
              className="h-7 w-full justify-between px-2.5 text-[11px]"
            >
              <span className="flex items-center gap-1.5">
                <RefreshCw
                  size={11}
                  aria-hidden="true"
                  className={busyLabel ? "animate-spin" : undefined}
                />
                Sync everything
              </span>
              <span className="text-[10px] text-muted-foreground">
                {formatLastSync(state?.lastSyncedAt, now)}
              </span>
            </Button>
          </div>
          <div className="max-h-56 overflow-y-auto p-2">
            {busyLabel && (
              <div className="mb-1.5 flex items-center gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-[11px] text-muted-foreground">
                <RefreshCw
                  size={11}
                  aria-hidden="true"
                  className="shrink-0 animate-spin"
                />
                <span className="truncate">{busyLabel}</span>
              </div>
            )}
            {entries.length ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {entries.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-start gap-2 rounded-md px-2 py-1.5 text-[11px] leading-snug hover:bg-muted/30"
                  >
                    <span
                      className={`mt-1 size-1.5 shrink-0 rounded-full ${
                        entry.level === "error"
                          ? "bg-destructive"
                          : entry.level === "success"
                            ? "bg-emerald-500"
                            : "bg-muted-foreground/60"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="m-0 break-words text-foreground">
                        {entry.message}
                      </p>
                      <span className="text-[10px] text-muted-foreground">
                        {formatLogTime(entry.at)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                {connected ? (
                  <p className="m-0">No sync activity yet. Click Sync now.</p>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <p className="m-0">OneNote sync isn&apos;t connected yet.</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setLogOpen(false);
                        if (!settingsOpen) onToggleSettings();
                      }}
                    >
                      Open settings
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <Button
        type="button"
        variant={logOpen ? "secondary" : "ghost"}
        size="sm"
        title={
          activeOneNote
            ? hasUnsyncedChanges
              ? `Unsynced changes in "${ctx.activeNote!.title}" · ${formatLastSync(activeOneNote.lastSyncedAt, now)}`
              : `"${ctx.activeNote!.title}" · ${formatLastSync(activeOneNote.lastSyncedAt, now)}`
            : "Show sync log"
        }
        aria-expanded={logOpen}
        onClick={() => setLogOpen((open) => !open)}
        className="h-7 min-w-0 flex-1 justify-start gap-2 px-2 text-xs font-normal text-muted-foreground hover:text-sidebar-foreground"
      >
        {hasUnsyncedChanges && !busyLabel ? (
          <span
            className="size-2 shrink-0 rounded-full bg-amber-500"
            aria-hidden="true"
          />
        ) : (
          <RefreshCw
            size={12}
            aria-hidden="true"
            className={
              busyLabel
                ? "shrink-0 animate-spin text-sidebar-foreground"
                : "shrink-0 opacity-75"
            }
          />
        )}
        <span className="truncate">{label}</span>
      </Button>
      <Button
        type="button"
        variant={settingsOpen ? "secondary" : "ghost"}
        size="icon-xs"
        aria-label="Settings"
        aria-pressed={settingsOpen}
        title={`Settings (${shortcutHint})`}
        onClick={() => {
          setLogOpen(false);
          onToggleSettings();
        }}
        className="shrink-0 text-muted-foreground hover:text-sidebar-foreground"
      >
        <Settings size={14} aria-hidden="true" />
      </Button>
    </div>
  );
}

export function SyncSettingsPage({
  autoSync,
  appearance,
  shortcutHint,
  onSetAppearance,
  hiddenOverviewTags,
  onSetHiddenOverviewTags,
  onClose,
  onOpenGitSettings,
  onSyncGit,
  getLatestNotes,
  activeNote,
  getActiveScene,
  onCommitNotes,
  onStatusMessage,
  onSynced,
}: SyncSettingsPageProps) {
  const [state, setState] = useState<OneNoteState>();
  const [config, setConfig] = useState<OneNoteConfig>({
    clientId: "",
    tenant: "",
    sharePointOrigin: "",
  });
  const [showConfig, setShowConfig] = useState(false);
  const [hiddenTagDraft, setHiddenTagDraft] = useState("");
  function addHiddenTag() {
    const tag = hiddenTagDraft.trim().replace(/^#/, "").toLowerCase();
    setHiddenTagDraft("");
    if (!tag || hiddenOverviewTags.includes(tag)) return;
    onSetHiddenOverviewTags([...hiddenOverviewTags, tag]);
  }
  const [deviceCode, setDeviceCode] = useState<OneNoteSignInStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");
  const [pushResult, setPushResult] = useState<OneNotePushResult | null>(null);

  const syncCtx: OneNoteSyncContext = {
    getLatestNotes,
    activeNote,
    getActiveScene,
    onCommitNotes,
    onStatusMessage,
    onSynced,
  };

  useEffect(() => {
    const off = window.itonox.oneNote.onDeviceCode((status) => {
      setDeviceCode(status);
    });
    return off;
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  useEffect(() => {
    setError("");
    setPushResult(null);
    void window.itonox.oneNote
      .getState()
      .then((loaded) => {
        setState(loaded);
        setConfig(loaded.config);
        setShowConfig(
          !loaded.config.sharePointOrigin ||
            !loaded.config.clientId ||
            !loaded.config.tenant,
        );
        if (autoSync && loaded.signedInRead && loaded.selectedNotebookIds.length) {
          void syncNow();
        }
      })
      .catch((err) => setError(errorMessage(err)));
  }, [autoSync]);

  const activeDiff = useMemo(() => {
    if (!activeNote?.oneNote || activeNote.kind !== "canvas") {
      return null;
    }
    const { elements } = getActiveScene();
    return diffSceneForOneNote(
      activeNote.oneNote.pageId,
      elements,
      activeNote.oneNote.baselineText,
    );
  }, [activeNote, getActiveScene]);

  async function runAction(label: string, fn: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
      setDeviceCode(null);
    }
  }

  async function saveConfig(event: React.FormEvent) {
    event.preventDefault();
    await runAction("Saving connection…", async () => {
      const next = await window.itonox.oneNote.saveConfig(config);
      setState(next);
      setConfig(next.config);
      setShowConfig(false);
    });
  }

  async function signIn(resource: "read" | "write") {
    await runAction(
      resource === "read"
        ? "Waiting for Microsoft sign-in (Read)…"
        : "Waiting for Microsoft sign-in (Write)…",
      async () => {
        const next = await window.itonox.oneNote.signIn(resource);
        setState(next);
        onSynced?.();
        if (resource === "read" && !next.notebooks.length) {
          const discovered = await window.itonox.oneNote.discoverNotebooks();
          setState(discovered.state);
          if (discovered.errors.length) setError(discovered.errors[0]!);
        }
      },
    );
  }

  async function discover() {
    await runAction("Discovering SharePoint notebooks…", async () => {
      const discovered = await window.itonox.oneNote.discoverNotebooks();
      setState(discovered.state);
      if (discovered.errors.length) setError(discovered.errors[0]!);
    });
  }

  async function toggleNotebook(id: string) {
    if (!state) return;
    const selected = state.selectedNotebookIds.includes(id)
      ? state.selectedNotebookIds.filter((item) => item !== id)
      : [...state.selectedNotebookIds, id];
    setState(await window.itonox.oneNote.selectNotebooks(selected));
  }

  async function syncNow() {
    await runAction("Syncing with OneNote…", async () => {
      const res = await runFullOneNoteSync(syncCtx, (label) => setBusy(label));
      if (res.state) setState(res.state);
      setSummary(res.summary);
      if (res.firstError) setError(res.firstError);
    });
  }

  async function pushActiveNote() {
    if (!activeNote?.oneNote) return;
    await runAction("Syncing page to OneNote…", async () => {
      const scene = getActiveScene();
      const result = await pushNoteToOneNote(
        activeNote,
        scene.elements,
        scene.files,
        (els, files) => renderFallbackElementPng(els, files, scene.background),
        (req) => window.itonox.oneNote.pushSection(req),
      );
      setPushResult(result);
      setState(await window.itonox.oneNote.getState());
      appendSyncLog("success", `Synced page to OneNote: ${result.name}`);
      onStatusMessage(`Synced to OneNote: ${result.name}`);
      onSynced?.();
    });
  }

  const hasActiveEdits =
    !!activeDiff &&
    (activeDiff.textEdits.length > 0 ||
      activeDiff.newTextBoxes.length > 0 ||
      activeDiff.fallbackElementIds.length > 0);

  return (
    <div className="flex-1 overflow-y-auto bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-8 py-8">
        {/* Page Header */}
        <header className="flex items-center justify-between gap-4 border-b border-border pb-5">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Back"
              disabled={!!busy}
              onClick={onClose}
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </Button>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
              <p className="text-xs text-muted-foreground">
                Sync notebooks with OneNote or Git and customize appearance.
              </p>
            </div>
          </div>
          <kbd className="rounded-md border border-border bg-muted/50 px-2 py-1 font-mono text-[11px] text-muted-foreground">
            {shortcutHint}
          </kbd>
        </header>

        {/* OneNote Sync Card */}
        <section className="overflow-hidden rounded-xl border border-border bg-card/50">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-indigo-500/15 text-indigo-400">
                <Cloud size={18} aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-medium">OneNote sync</h2>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                    <span
                      className={`size-1.5 rounded-full ${
                        state?.signedInRead
                          ? "bg-emerald-500"
                          : "bg-muted-foreground/50"
                      }`}
                    />
                    {state?.signedInRead
                      ? state.signedInWrite
                        ? "Read & Write"
                        : "Read only"
                      : "Signed out"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatLastSync(state?.lastSyncedAt)} · Overwrites sections in
                  place
                </p>
                {state?.storageEncrypted === false && (
                  <p className="mt-0.5 text-[11px] text-amber-500">
                    OS credential encryption is unavailable; sign-in lasts for
                    this session only.
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!state?.signedInRead ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={!!busy || !state?.config.sharePointOrigin}
                  onClick={() => void signIn("read")}
                >
                  Sign in
                </Button>
              ) : (
                <>
                  {!state.signedInWrite && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!!busy}
                      onClick={() => void signIn("write")}
                    >
                      Enable write
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    disabled={!!busy || !state.selectedNotebookIds.length}
                    onClick={() => void syncNow()}
                  >
                    <RefreshCw
                      size={13}
                      aria-hidden="true"
                      className={busy ? "animate-spin" : undefined}
                    />
                    Sync now
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!!busy}
                    onClick={() =>
                      void runAction("Signing out…", async () => {
                        setState(await window.itonox.oneNote.signOut());
                        onSynced?.();
                      })
                    }
                  >
                    Sign out
                  </Button>
                </>
              )}
            </div>
          </div>

          {deviceCode && (
            <div className="border-t border-border bg-muted/30 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <p className="text-muted-foreground">
                    Open{" "}
                    <a
                      href={deviceCode.verificationUri}
                      target="_blank"
                      rel="noreferrer"
                      className="text-foreground underline"
                    >
                      {deviceCode.verificationUri}
                    </a>{" "}
                    and enter this code:
                  </p>
                  <p className="mt-1 font-mono text-lg font-semibold tracking-widest text-foreground">
                    {deviceCode.code}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => window.itonox.oneNote.cancelSignIn()}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {/* SharePoint Connection Collapsible */}
          <div className="border-t border-border">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setShowConfig((v) => !v)}
              className="h-auto w-full justify-between rounded-none px-5 py-3 text-xs font-medium text-muted-foreground hover:bg-muted/30 hover:text-foreground"
            >
              <span>SharePoint connection</span>
              <span className="flex items-center gap-2">
                {state?.config.sharePointOrigin && !showConfig && (
                  <span className="font-normal text-muted-foreground/80">
                    {state.config.sharePointOrigin.replace(/^https?:\/\//, "")}
                  </span>
                )}
                {showConfig ? (
                  <ChevronDown size={14} aria-hidden="true" />
                ) : (
                  <ChevronRight size={14} aria-hidden="true" />
                )}
              </span>
            </Button>

            {showConfig && (
              <form
                className="flex flex-col gap-3.5 border-t border-border/60 bg-muted/20 px-5 py-4"
                onSubmit={(e) => void saveConfig(e)}
              >
                <Field className="flex flex-col gap-1.5">
                  <FieldLabel className="text-xs text-muted-foreground">
                    SharePoint tenant URL
                  </FieldLabel>
                  <Input
                    placeholder="https://contoso.sharepoint.com"
                    value={config.sharePointOrigin}
                    onValueChange={(sharePointOrigin) =>
                      setConfig({ ...config, sharePointOrigin })
                    }
                  />
                </Field>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field className="flex flex-col gap-1.5">
                    <FieldLabel className="text-xs text-muted-foreground">
                      Entra Client ID
                    </FieldLabel>
                    <Input
                      placeholder="Application (client) ID"
                      value={config.clientId}
                      onValueChange={(clientId) =>
                        setConfig({ ...config, clientId })
                      }
                    />
                  </Field>
                  <Field className="flex flex-col gap-1.5">
                    <FieldLabel className="text-xs text-muted-foreground">
                      Entra Tenant ID
                    </FieldLabel>
                    <Input
                      placeholder="organizations"
                      value={config.tenant}
                      onValueChange={(tenant) =>
                        setConfig({ ...config, tenant })
                      }
                    />
                  </Field>
                </div>
                <div className="flex justify-end pt-1">
                  <Button type="submit" size="sm" disabled={!!busy}>
                    Save connection
                  </Button>
                </div>
              </form>
            )}
          </div>

          {/* Notebooks Selection */}
          {state?.signedInRead && (
            <div className="border-t border-border px-5 py-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Notebooks
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() => void discover()}
                >
                  Refresh list
                </Button>
              </div>
              {state.notebooks.length ? (
                <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                  {state.notebooks.map((nb) => {
                    const checked = state.selectedNotebookIds.includes(nb.id);
                    return (
                      <Button
                        key={nb.id}
                        type="button"
                        variant="ghost"
                        disabled={!!busy}
                        onClick={() => void toggleNotebook(nb.id)}
                        className="h-auto w-full justify-between rounded-lg px-2.5 py-2 text-left text-sm font-normal"
                      >
                        <span className="truncate">{nb.name}</span>
                        <span
                          className={`grid size-4 shrink-0 place-items-center rounded border transition-colors ${
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-transparent"
                          }`}
                        >
                          {checked && <Check size={11} aria-hidden="true" />}
                        </span>
                      </Button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Click Refresh list to discover your SharePoint notebooks.
                </p>
              )}
            </div>
          )}

          {/* Active OneNote Page Push Row */}
          {activeNote?.oneNote && activeDiff && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-5 py-3.5">
              <div className="text-xs">
                <div className="font-medium text-foreground">
                  Open page: {activeNote.oneNote.sectionName}
                </div>
                <div className="text-muted-foreground">
                  {activeDiff.textEdits.length} text edits ·{" "}
                  {activeDiff.newTextBoxes.length} new boxes ·{" "}
                  {activeDiff.fallbackElementIds.length} drawing elements
                  {activeDiff.unsupportedCount > 0 &&
                    ` · ${activeDiff.unsupportedCount} unsupported`}
                </div>
                {pushResult && (
                  <div className="mt-1 text-emerald-500">
                    Synced to OneNote: {pushResult.name}
                  </div>
                )}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!!busy || !state?.signedInWrite || !hasActiveEdits}
                onClick={() => void pushActiveNote()}
              >
                Sync page now
              </Button>
            </div>
          )}

          {(busy || summary || error) && (
            <div className="border-t border-border px-5 py-3">
              {busy && <p className="text-xs text-muted-foreground">{busy}</p>}
              {summary && !busy && (
                <p className="text-xs text-muted-foreground">{summary}</p>
              )}
              {error && (
                <Alert variant="destructive" className="mt-2">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </section>

        {/* Git Sync Card */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
              <GitBranch size={17} aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-medium">Git sync</h2>
              <p className="text-xs text-muted-foreground">
                Back up local note files and conversations to a Git remote.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!!busy}
              onClick={onOpenGitSettings}
            >
              Configure
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!!busy}
              onClick={onSyncGit}
            >
              Sync Git
            </Button>
          </div>
        </section>

        {/* Appearance Card */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
              {appearance === "dark" ? (
                <Moon size={17} aria-hidden="true" />
              ) : (
                <Sun size={17} aria-hidden="true" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-medium">Appearance</h2>
              <p className="text-xs text-muted-foreground">
                Choose between light and dark workspace themes.
              </p>
            </div>
          </div>
          <div className="inline-flex gap-1 rounded-lg border border-border bg-muted/40 p-1">
            <Button
              type="button"
              size="xs"
              variant={appearance === "light" ? "secondary" : "ghost"}
              onClick={() => onSetAppearance("light")}
              className="gap-1.5"
            >
              <Sun size={12} aria-hidden="true" />
              Light
            </Button>
            <Button
              type="button"
              size="xs"
              variant={appearance === "dark" ? "secondary" : "ghost"}
              onClick={() => onSetAppearance("dark")}
              className="gap-1.5"
            >
              <Moon size={12} aria-hidden="true" />
              Dark
            </Button>
          </div>
        </section>

        {/* All notes view Card */}
        <section className="flex flex-col gap-3 rounded-xl border border-border bg-card/50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
              <EyeOff size={17} aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-medium">Hidden tags</h2>
              <p className="text-xs text-muted-foreground">
                Tags not shown on note cards in the All notes view.
              </p>
            </div>
          </div>
          <div
            className="flex flex-wrap items-center gap-1.5"
            aria-label="Hidden tags"
          >
            {hiddenOverviewTags.length ? (
              hiddenOverviewTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 py-0.5 pr-1 pl-2 text-xs"
                >
                  {tag}
                  <button
                    type="button"
                    className="grid size-4 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={`Show tag ${tag} in All notes`}
                    onClick={() =>
                      onSetHiddenOverviewTags(
                        hiddenOverviewTags.filter((item) => item !== tag),
                      )
                    }
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </span>
              ))
            ) : (
              <span className="text-xs text-muted-foreground">
                All tags are shown.
              </span>
            )}
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              addHiddenTag();
            }}
          >
            <Input
              value={hiddenTagDraft}
              onValueChange={setHiddenTagDraft}
              placeholder="Tag to hide"
              aria-label="Tag to hide"
              className="h-8 max-w-60 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={!hiddenTagDraft.trim()}
            >
              Hide
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
