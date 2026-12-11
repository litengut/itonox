/** @jsxImportSource @solidjs/web */
import { itonox } from "@itonox/core/bridge";
import { diffSceneForOneNote } from "@itonox/onenote";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/solid/collapsible";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@itonox/ui/Popover";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Cloud,
  EyeOff,
  Folder,
  GitBranch,
  MessageSquare,
  Moon,
  PanelLeft,
  RefreshCw,
  ScrollText,
  Settings,
  Sun,
  TriangleAlert,
  X,
} from "lucide";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import type { ExtensionApp } from "@itonox/core/extensions";
import type { GitLogEntry } from "@itonox/library/types";
import type { Note } from "@itonox/notes";
import { getEffectiveKeys, keyComboToLabel } from "@itonox/core/keybindings";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { cn } from "@itonox/ui/cn";
import { Kbd } from "@itonox/ui/Kbd";
import {
  alert,
  checkbox,
  checkboxIndicator,
  field as fieldClass,
  fieldInput,
  fieldLabel,
  segmented,
  segmentedIndicator,
  segmentedItem,
  spin,
  switchRoot,
  switchThumb,
} from "@itonox/ui/styles";
import {
  appendSyncLog,
  applyOneNotePush,
  clearSyncLog,
  errorMessage,
  formatLastSync,
  formatLogTime,
  pushOneNoteScene,
  runFullOneNoteSync,
  syncLog,
  syncSingleNote,
  type OneNoteSyncContext,
} from "../syncActions";
import { relativeTime, fullTime } from "@itonox/ui/time";
import { pushNoteToOneNote } from "@itonox/onenote-sync/sync";
import type { SyncLogEntry } from "../syncActions";
import type {
  OneNoteConfig,
  OneNotePushResult,
  OneNoteSignInStatus,
  OneNoteState,
} from "@itonox/onenote-sync/types";

const dotColor: Record<SyncLogEntry["level"], string> = {
  info: "bg-fg-faint",
  success: "bg-success",
  error: "bg-danger",
};

/** Bumped after every OneNote change, so views that read OneNote state refresh. */
const [syncVersion, setSyncVersion] = createSignal(0);
export const oneNoteSyncVersion = syncVersion;
export const bumpOneNoteSync = () => setSyncVersion((v) => v + 1);

function syncContext(app: ExtensionApp): OneNoteSyncContext {
  return {
    getLatestNotes: app.latestNotes,
    activeNote: app.activeNote(),
    getActiveScene: app.activeScene,
    onCommitNotes: app.commitNotes,
    onReloadCanvas: app.reloadCanvas,
    onStatusMessage: app.showMessage,
    onSynced: bumpOneNoteSync,
  };
}

/**
 * A sync to start when the OneNote settings section shows: "force"
 * re-downloads every section, "pull" only downloads.
 */
export type OneNoteAutoSync = false | "sync" | "force" | "pull";
const [pendingAutoSync, setPendingAutoSync] = createSignal<OneNoteAutoSync>(false);

/** Opens the OneNote settings section and syncs there (signing in first if needed). */
export function syncFromSettings(
  app: { openSettings: (section?: string) => void },
  mode: Exclude<OneNoteAutoSync, false> = "sync",
) {
  setPendingAutoSync(mode);
  app.openSettings("onenote");
}

/**
 * Progress of a OneNote sync run from the footer or the command palette,
 * shared so the footer shows a sync the palette started.
 */
const [footerBusyLabel, setFooterBusyLabel] = createSignal<string | null>(null);

/**
 * Downloads OneNote changes in place, without opening Settings. Progress
 * shows in the sync footer; a missing sign-in opens Settings instead.
 */
export async function pullFromOneNote(app: ExtensionApp) {
  if (footerBusyLabel()) return;
  const latest = await itonox.oneNote.getState().catch(() => undefined);
  if (!latest?.signedInRead || !latest.selectedNotebookIds.length) {
    app.showMessage("Sign in to OneNote and choose notebooks to pull from.");
    app.openSettings("onenote");
    return;
  }
  setFooterBusyLabel("Pulling from OneNote…");
  try {
    const res = await runFullOneNoteSync(syncContext(app), setFooterBusyLabel, {
      pullOnly: true,
    });
    if (res.firstError) app.showMessage(res.firstError);
  } catch (err) {
    const msg = errorMessage(err);
    appendSyncLog("error", msg);
    app.showMessage(msg);
  } finally {
    setFooterBusyLabel(null);
    bumpOneNoteSync();
  }
}

function useSyncContext() {
  const app = useApp();
  return (): OneNoteSyncContext => ({
    getLatestNotes: app.latestNotes,
    activeNote: app.activeNote(),
    getActiveScene: app.getActiveScene,
    onCommitNotes: app.commit,
    onReloadCanvas: app.reloadCanvas,
    onStatusMessage: app.setMessage,
    onSynced: bumpOneNoteSync,
  });
}

/** Banner above a note that has a OneNote conflict copy. */
export function OneNoteConflictBanner(props: { note: Note }) {
  const app = useApp();
  const [busy, setBusy] = createSignal(false);

  const view = createMemo(() => {
    const note = props.note;
    const notes = app.notes();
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
    if (!isConflictCopy && !counterpart) return undefined;
    const localNote = isConflictCopy ? counterpart : note;
    const remoteNote = isConflictCopy ? note : counterpart;
    return {
      isConflictCopy,
      counterpart,
      localNote,
      remoteNote,
      summary:
        remoteNote?.oneNote?.conflictSummary ??
        "This page changed in OneNote while you also had unsynced local edits.",
    };
  });

  const open = (id: string) => app.open(id, undefined, true);

  function useRemoteVersion() {
    const v = view();
    const remoteNote = v?.remoteNote;
    if (!v || !remoteNote) return;
    const notes = app.latestNotes();
    const cleanTitle = remoteNote.title.replace(/\s*\(OneNote conflict\)$/i, "");
    const cleanTags = (remoteNote.tags ?? []).filter((t) => t !== "onenote-conflict");
    const cleanLink = remoteNote.oneNote
      ? {
          ...remoteNote.oneNote,
          conflictOf: undefined,
          conflictSummary: undefined,
          lastSyncedAt: Date.now(),
        }
      : undefined;
    const localNote = v.localNote;
    if (localNote) {
      app.commit(
        notes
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
          ),
      );
      open(localNote.id);
    } else {
      app.commit(
        notes.map((n) =>
          n.id === remoteNote.id
            ? { ...n, title: cleanTitle, tags: cleanTags, oneNote: cleanLink }
            : n,
        ),
      );
    }
    appendSyncLog("success", `Resolved conflict for "${cleanTitle}" (kept OneNote version).`);
    app.setMessage(`Resolved conflict: using OneNote version of "${cleanTitle}".`);
    bumpOneNoteSync();
  }

  async function keepLocalAndPush() {
    const v = view();
    const localNote = v?.localNote;
    if (!v || !localNote?.oneNote || busy()) return;
    setBusy(true);
    try {
      const scene =
        props.note.id === localNote.id
          ? app.getActiveScene()
          : { elements: localNote.elements, files: localNote.files, background: "#ffffff" };
      const pushed = await pushOneNoteScene(localNote, scene);
      app.commit(
        app
          .latestNotes()
          .filter((n) => n.id !== v.remoteNote?.id)
          .map((n) =>
            n.id === localNote.id && n.oneNote
              ? applyOneNotePush(n, pushed, Date.now())
              : n,
          ),
      );
      open(localNote.id);
      appendSyncLog(
        "success",
        `Resolved conflict for "${localNote.title}" (kept local version & overwrote OneNote).`,
      );
      app.setMessage(`Resolved conflict: kept local "${localNote.title}" and updated OneNote.`);
      bumpOneNoteSync();
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", `Conflict resolution failed: ${msg}`);
      app.setMessage(msg);
    } finally {
      setBusy(false);
    }
  }

  function keepBoth() {
    const v = view();
    const remoteNote = v?.remoteNote;
    if (!v || !remoteNote) return;
    app.commit(
      app.latestNotes().map((n) =>
        n.id === remoteNote.id
          ? {
              ...n,
              title: n.title.replace(/\s*\(OneNote conflict\)$/i, " (Copy)"),
              tags: (n.tags ?? []).filter((t) => t !== "onenote-conflict"),
              oneNote: undefined,
            }
          : n,
      ),
    );
    appendSyncLog("info", `Kept both versions of "${v.localNote?.title ?? remoteNote.title}".`);
    app.setMessage("Kept both notes as separate copies.");
    bumpOneNoteSync();
  }

  return (
    <Show when={view()}>
      {(v) => (
        <div
          class="flex flex-wrap items-center justify-between gap-2.5 border-b border-[color-mix(in_oklch,var(--warning)_35%,transparent)] bg-[color-mix(in_oklch,var(--warning)_12%,transparent)] px-4 py-[9px] text-xs"
          role="alert"
        >
          <div class="flex min-w-0 items-start gap-2.5">
            <Icon icon={TriangleAlert} size={15} class="mt-0.5 text-warning" />
            <div>
              <div class="font-medium">
                {v().isConflictCopy
                  ? "OneNote conflict copy (remote version)"
                  : "OneNote conflict detected (your local version)"}
              </div>
              <p class="m-0 text-xs text-surface-muted">{v().summary}</p>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <Show when={v().counterpart}>
              {(other) => (
                <Button size="xs" disabled={busy()} onClick={() => open(other().id)}>
                  {v().isConflictCopy ? "View local version" : "View OneNote version"}
                </Button>
              )}
            </Show>
            <Show when={v().localNote?.oneNote}>
              <Button
                size="xs"
                variant="primary"
                disabled={busy()}
                onClick={() => void keepLocalAndPush()}
              >
                Keep local &amp; overwrite OneNote
              </Button>
            </Show>
            <Show when={v().remoteNote}>
              <Button size="xs" variant="outline" disabled={busy()} onClick={useRemoteVersion}>
                Use OneNote version
              </Button>
              <Button size="xs" disabled={busy()} onClick={keepBoth}>
                Keep both
              </Button>
            </Show>
          </div>
        </div>
      )}
    </Show>
  );
}

/** Sync status row at the bottom of the sidebar, with the sync log popover. */
export function OneNoteSyncFooter() {
  const app = useApp();
  const context = useSyncContext();
  const [state, setState] = createSignal<OneNoteState>();
  const busyLabel = footerBusyLabel;
  const setBusyLabel = setFooterBusyLabel;
  const [logOpen, setLogOpen] = createSignal(false);
  const [now, setNow] = createSignal(Date.now());

  createEffect(
    () => oneNoteSyncVersion(),
    () => {
      void itonox.oneNote
        .getState()
        .then((loaded) => setState(loaded))
        .catch(() => {});
    },
  );

  onSettled(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  });

  const openSettings = () => {
    setLogOpen(false);
    if (!app.settingsOpen()) app.openSettings("onenote");
  };

  async function runSyncAll() {
    if (busyLabel()) return;
    const latest = await itonox.oneNote.getState().catch(() => state());
    if (!latest?.signedInRead || !latest.selectedNotebookIds.length) {
      openSettings();
      return;
    }
    setBusyLabel("Syncing all…");
    try {
      const res = await runFullOneNoteSync(context(), (label) => setBusyLabel(label));
      if (res.state) setState(res.state);
      setNow(Date.now());
      if (res.firstError) app.setMessage(res.firstError);
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", msg);
      app.setMessage(msg);
    } finally {
      setBusyLabel(null);
    }
  }

  async function runSyncCurrentNote() {
    const note = app.activeNote();
    if (busyLabel() || !note?.oneNote) return;
    setBusyLabel(`Syncing "${note.title}"…`);
    try {
      const res = await syncSingleNote(context(), (label) => setBusyLabel(label));
      if (res.state) setState(res.state);
      setNow(Date.now());
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", msg);
      app.setMessage(msg);
    } finally {
      setBusyLabel(null);
    }
  }

  const activeOneNote = () => app.activeNote()?.oneNote;
  const diffCountCache = new WeakMap<
    readonly unknown[],
    { baseline: unknown; count: number }
  >();
  const unsyncedCount = createMemo(() => {
    const note = app.activeNote();
    oneNoteSyncVersion();
    if (!note?.oneNote || note.kind !== "canvas") return 0;
    const cached = diffCountCache.get(note.elements);
    if (cached && cached.baseline === note.oneNote.baselineText) {
      return cached.count;
    }
    const diff = diffSceneForOneNote(
      note.oneNote.pageId,
      note.elements,
      note.oneNote.baselineText,
    );
    const count =
      diff.textEdits.length +
      diff.newTextBoxes.length +
      diff.fallbackElementIds.length;
    diffCountCache.set(note.elements, {
      baseline: note.oneNote.baselineText,
      count,
    });
    return count;
  });
  /**
   * Unsynced means sync has something to upload: the same diff that sync
   * pushes. Not `note.updated` after `lastSyncedAt`: tags, titles, AI tagging
   * and edits sync can't upload bump that too, and since a sync that uploads
   * nothing leaves `lastSyncedAt` alone, the note stayed "Unsynced" for good.
   */
  const hasUnsynced = () => !!activeOneNote() && unsyncedCount() > 0;
  /**
   * Which sync the footer reports: OneNote for notes linked to a OneNote page,
   * Git for every other note. With no note open, OneNote when it's connected
   * (or nothing is set up), Git otherwise.
   */
  const mode = (): "onenote" | "git" => {
    const note = app.activeNote();
    if (note) return note.oneNote ? "onenote" : "git";
    return state()?.signedInRead || !app.gitStatus()?.remote ? "onenote" : "git";
  };
  const git = () => app.gitStatus();
  const gitLastSync = () => formatLastSync(git()?.lastSyncedAt ?? undefined, now());
  const gitNoteUnsynced = () => {
    const note = app.activeNote();
    return !!note && !!git()?.remote && !!git()?.pendingIds.includes(note.id);
  };
  const gitUnsynced = () =>
    !!git()?.remote && (app.activeNote() ? gitNoteUnsynced() : !!git()?.pending);
  const gitLabel = () => {
    if (app.syncing()) return "Syncing with Git…";
    const status = git();
    if (!status?.remote) return app.activeNote() ? "Local note" : "Git not set up";
    if (status.lastError) return "Git sync failed";
    if (app.activeNote())
      return gitNoteUnsynced() ? `Unsynced · ${gitLastSync()}` : gitLastSync();
    return status.pending
      ? `${status.pending} unsynced · ${gitLastSync()}`
      : gitLastSync();
  };
  const gitTitle = () => {
    const status = git();
    if (!status?.remote) return "Git sync isn’t set up. Click for options.";
    if (status.lastError) return `Git sync failed: ${status.lastError}`;
    const note = app.activeNote();
    const subject = note ? `"${note.title || "Untitled"}"` : "Notes";
    return `${gitUnsynced() ? "Unsynced changes · " : ""}${subject} · Git ${status.branch} · ${gitLastSync()}`;
  };
  const busy = () => (mode() === "git" ? app.syncing() : !!busyLabel());

  // Git history for the popover: the open note's commits, or the library's.
  const [gitLog, setGitLog] = createSignal<GitLogEntry[]>([]);
  const [gitLogLoading, setGitLogLoading] = createSignal(false);
  let gitLogRequest = 0;
  createEffect(
    () =>
      logOpen() && mode() === "git"
        ? `${app.activeNote()?.id ?? ""}|${git()?.lastSyncedAt ?? ""}|${git()?.pending ?? ""}|${app.syncing()}`
        : null,
    (key) => {
      if (key === null) return;
      const request = ++gitLogRequest;
      const noteId = app.activeNote()?.id;
      setGitLogLoading(true);
      void itonox
        .gitLog({ noteId, limit: 40 })
        .then((entries) => {
          if (request === gitLogRequest) setGitLog(entries);
        })
        .catch(() => {
          if (request === gitLogRequest) setGitLog([]);
        })
        .finally(() => {
          if (request === gitLogRequest) setGitLogLoading(false);
        });
    },
  );
  const unsynced = () => (mode() === "git" ? gitUnsynced() : hasUnsynced());

  const label = () => {
    if (mode() === "git") return gitLabel();
    const busy = busyLabel();
    if (busy) return busy;
    const note = app.activeNote();
    if (!note) return formatLastSync(state()?.lastSyncedAt, now());
    const link = note.oneNote!;
    return hasUnsynced()
      ? `Unsynced · ${formatLastSync(link.lastSyncedAt, now())}`
      : formatLastSync(link.lastSyncedAt, now());
  };

  return (
    <div class="flex flex-none items-center gap-1 px-2 py-1.5 text-fg" aria-label="Sync status">
      <Popover open={logOpen()} onOpenChange={(open) => setLogOpen(open)}>
        <PopoverTrigger
          class="flex h-7 min-w-0 flex-1 basis-0 cursor-default items-center gap-2 rounded-sm bg-transparent px-2 text-left text-xs text-fg-muted hover:bg-hover hover:text-fg data-open:bg-hover data-open:text-fg"
          title={
            mode() === "git"
              ? gitTitle()
              : activeOneNote()
                ? `${hasUnsynced() ? "Unsynced changes in " : ""}"${app.activeNote()!.title}" · OneNote · ${formatLastSync(activeOneNote()!.lastSyncedAt, now())}`
                : "OneNote · Show sync log"
          }
        >
          <Show
            when={(unsynced() || (mode() === "git" && !!git()?.lastError)) && !busy()}
            fallback={
              <Icon
                icon={busy() ? RefreshCw : mode() === "git" ? GitBranch : Cloud}
                size={12}
                class={busy() ? spin : "opacity-75"}
              />
            }
          >
            <span
              class={cn(
                "size-2 flex-none rounded-full",
                mode() === "git" && git()?.lastError ? "bg-danger" : "bg-warning",
              )}
              aria-hidden="true"
            />
          </Show>
          <span class="min-w-0 truncate">{label()}</span>
        </PopoverTrigger>
        <PopoverContent class="flex w-[300px] flex-col overflow-hidden p-0" side="top" align="start" sideOffset={8}>
          <div class="flex items-center justify-between pt-2 pr-2.5 pb-1 pl-3 text-xs font-semibold">
            <span>Sync</span>
            <Show when={syncLog().length > 0}>
              <Button size="xs" onClick={clearSyncLog}>
                Clear
              </Button>
            </Show>
          </div>
          <div class="flex flex-col gap-1.5 border-b border-separator px-2 pt-1.5 pb-2">
            <Show when={mode() === "git"}>
              <div class="flex items-center justify-between gap-2 rounded-sm bg-field px-2 py-1.5">
                <div class="min-w-0">
                  <div class="flex min-w-0 items-center gap-1.5 font-medium">
                    <Icon icon={GitBranch} size={11} class="flex-none opacity-75" />
                    <span class="truncate">
                      {app.activeNote() ? app.activeNote()!.title || "Untitled" : "Git sync"}
                    </span>
                  </div>
                  <div class="m-0 text-[11px] text-fg-muted">
                    <Show
                      when={git()?.remote}
                      fallback={
                        git()?.autoCommit
                          ? "Committed locally · no remote"
                          : "Git sync isn’t set up"
                      }
                    >
                      <Show when={git()?.lastError}>
                        <span class="text-danger">Last sync failed · </span>
                      </Show>
                      <Show when={gitUnsynced() && !git()?.lastError}>
                        <span class="text-warning">
                          {app.activeNote()
                            ? "Unsynced changes · "
                            : `${git()!.pending} unsynced · `}
                        </span>
                      </Show>
                      {gitLastSync()} · {git()!.branch}
                    </Show>
                  </div>
                </div>
                <Show
                  when={git()?.remote}
                  fallback={
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        setLogOpen(false);
                        void app.showGitSettings();
                      }}
                    >
                      Set up
                    </Button>
                  }
                >
                  <Button
                    size="xs"
                    variant={gitUnsynced() ? "primary" : "outline"}
                    disabled={app.syncing() || !app.ready()}
                    onClick={() => {
                      setLogOpen(false);
                      void app.syncNotes();
                    }}
                  >
                    <Icon icon={RefreshCw} size={11} class={app.syncing() ? spin : ""} />
                    Sync Git
                  </Button>
                </Show>
              </div>
              <Show when={git()?.lastError}>
                <p class="m-0 px-1 text-[11px] break-words text-danger">{git()!.lastError}</p>
              </Show>
            </Show>
            <Show when={app.activeNote()?.oneNote}>
              <div class="flex items-center justify-between gap-2 rounded-sm bg-field px-2 py-1.5">
                <div class="min-w-0">
                  <div class="min-w-0 truncate font-medium">{app.activeNote()!.title}</div>
                  <div class="m-0 text-[11px] text-fg-muted">
                    <Show when={hasUnsynced()}>
                      <span class="text-warning">Unsynced changes · </span>
                    </Show>
                    {formatLastSync(activeOneNote()!.lastSyncedAt, now())}
                  </div>
                </div>
                <Show
                  when={state()?.signedInWrite}
                  fallback={
                    // Uploading needs the separate write sign-in; say so
                    // instead of showing a disabled button.
                    <Button
                      size="xs"
                      variant={hasUnsynced() ? "primary" : "outline"}
                      disabled={!!busyLabel()}
                      title="Uploading to OneNote needs write access. Opens Settings."
                      onClick={openSettings}
                    >
                      Enable write
                    </Button>
                  }
                >
                  <Button
                    size="xs"
                    variant={hasUnsynced() ? "primary" : "outline"}
                    disabled={!!busyLabel()}
                    onClick={() => void runSyncCurrentNote()}
                  >
                    <Icon icon={RefreshCw} size={11} class={busyLabel() ? spin : ""} />
                    Sync this note
                  </Button>
                </Show>
              </div>
            </Show>
            <Button
              size="sm"
              class="w-full justify-between"
              disabled={!!busyLabel()}
              onClick={() => void runSyncAll()}
            >
              <span class="inline-flex items-center gap-2">
                <Icon icon={RefreshCw} size={11} class={busyLabel() ? spin : ""} />
                {mode() === "git" ? "Sync OneNote" : "Sync everything"}
              </span>
              <span class="m-0 text-[11px] text-fg-muted">{formatLastSync(state()?.lastSyncedAt, now())}</span>
            </Button>
          </div>
          <Show
            when={mode() === "git"}
            fallback={
              <div class="max-h-[220px] overflow-y-auto p-1.5">
            <Show when={busyLabel()}>
              <div class="mb-1 flex items-center gap-2 rounded-sm bg-field px-2 py-1.5 text-[11.5px] text-fg-muted">
                <Icon icon={RefreshCw} size={11} class={spin} />
                <span class="min-w-0 truncate">{busyLabel()}</span>
              </div>
            </Show>
            {/* Read-only sign-in: syncing downloads, but never uploads edits. */}
            <Show when={state()?.signedInRead && !state()?.signedInWrite}>
              <div class="mb-1 flex items-start gap-2 rounded-sm bg-field px-2 py-1.5 text-[11.5px] leading-[1.35]">
                <Icon icon={TriangleAlert} size={12} class="mt-px flex-none text-warning" />
                <div class="min-w-0 flex-1">
                  <p class="m-0 text-fg">Write access isn’t enabled</p>
                  <p class="m-0 text-[11px] text-fg-muted">
                    Sync only downloads from OneNote. Your edits stay local until you enable write.
                  </p>
                </div>
                <Button size="xs" variant="outline" class="flex-none" onClick={openSettings}>
                  Enable write
                </Button>
              </div>
            </Show>
            <Show
              when={syncLog().length > 0}
              fallback={
                <div class="flex flex-col items-center gap-2 px-2 py-3.5 text-center text-xs text-fg-muted">
                  <Show
                    when={state()?.signedInRead}
                    fallback={
                      <>
                        <p>OneNote sync isn’t connected yet.</p>
                        <Button size="xs" variant="outline" onClick={openSettings}>
                          Open settings
                        </Button>
                      </>
                    }
                  >
                    <p>No sync activity yet. Use Sync everything.</p>
                  </Show>
                </div>
              }
            >
              <ul class="flex flex-col gap-0.5">
                <For each={syncLog()} keyed={(entry) => entry.id}>
                  {(entry) => (
                    <li class="flex gap-2 rounded-sm px-1.5 py-[5px] text-[11.5px] leading-[1.35] hover:bg-hover">
                      <span class={cn("mt-[5px] size-1.5 flex-none rounded-full", dotColor[entry().level])} aria-hidden="true" />
                      <div>
                        <p class="wrap-anywhere">{entry().message}</p>
                        <span class="m-0 text-[11px] text-fg-muted">{formatLogTime(entry().at)}</span>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
              </div>
            }
          >
            <div class="max-h-[260px] overflow-y-auto p-1.5">
              <div class="flex items-center justify-between px-1.5 pb-1 text-[11px] font-medium text-fg-muted">
                <span>{app.activeNote() ? "History of this note" : "Library history"}</span>
                <Show when={gitLogLoading()}>
                  <Icon icon={RefreshCw} size={10} class={spin} />
                </Show>
              </div>
              <Show
                when={gitLog().length > 0}
                fallback={
                  <p class="m-0 px-2 py-3.5 text-center text-xs text-fg-muted">
                    {gitLogLoading()
                      ? "Loading history…"
                      : git()?.autoCommit || git()?.remote
                        ? "No commits yet. Edits are committed shortly after you stop typing."
                        : "No Git history. Turn on automatic commits in Git sync settings."}
                  </p>
                }
              >
                <ul class="flex flex-col gap-0.5">
                  <For each={gitLog()} keyed={(entry) => entry.hash}>
                    {(entry) => (
                      <li
                        class="flex gap-2 rounded-sm px-1.5 py-[5px] text-[11.5px] leading-[1.35] hover:bg-hover"
                        title={`${entry().hash.slice(0, 7)} · ${entry().author} · ${fullTime(entry().at)}`}
                      >
                        <span
                          class={cn(
                            "mt-[5px] size-1.5 flex-none rounded-full",
                            entry().synced || !git()?.remote ? "bg-fg-muted/50" : "bg-warning",
                          )}
                          aria-hidden="true"
                        />
                        <div class="min-w-0">
                          <p class="wrap-anywhere">{entry().subject}</p>
                          <span class="m-0 text-[11px] text-fg-muted">
                            {relativeTime(entry().at, now())}
                            <Show when={git()?.remote && !entry().synced}>
                              <span class="text-warning"> · not pushed</span>
                            </Show>
                          </span>
                        </div>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </div>
          </Show>
        </PopoverContent>
      </Popover>
      <Button
        variant="ghost"
        size="icon-xs"
        class="text-fg-muted"
        aria-label="Settings"
        aria-pressed={app.settingsOpen() ? "true" : "false"}
        title={`Settings${settingsKeyLabel(app.keybindings()) ? ` (${settingsKeyLabel(app.keybindings())})` : ""}`}
        onClick={() => {
          setLogOpen(false);
          if (app.settingsOpen()) app.closeSettings();
          else app.openSettings();
        }}
      >
        <Icon icon={Settings} size={14} />
      </Button>
    </div>
  );
}

/** The current ⌘, (or rebound) Settings shortcut as a label. */
function settingsKeyLabel(overrides: Parameters<typeof getEffectiveKeys>[1]) {
  const first = getEffectiveKeys("open-settings", overrides)[0];
  return first ? keyComboToLabel(first) : undefined;
}

/** Connection, sign-in and sync state behind the OneNote Settings section. */
export function createOneNoteSettings() {
  const app = useApp();
  const context = useSyncContext();
  const [state, setState] = createSignal<OneNoteState>();
  const [config, setConfig] = createSignal<OneNoteConfig>({
    clientId: "",
    tenant: "",
    sharePointOrigin: "",
  });
  const [showConfig, setShowConfig] = createSignal(false);
  const [deviceCode, setDeviceCode] = createSignal<OneNoteSignInStatus | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);
  const [error, setError] = createSignal("");
  const [summary, setSummary] = createSignal("");
  const [pushResult, setPushResult] = createSignal<OneNotePushResult | null>(null);

  async function runAction(label: string, fn: () => Promise<void>) {
    if (busy()) return;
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

  async function syncNow(mode: { force?: boolean; pullOnly?: boolean } = {}) {
    const label = mode.pullOnly
      ? "Pulling from OneNote…"
      : mode.force
        ? "Force syncing with OneNote…"
        : "Syncing with OneNote…";
    await runAction(label, async () => {
      const res = await runFullOneNoteSync(context(), (label) => setBusy(label), mode);
      if (res.state) setState(res.state);
      setSummary(res.summary);
      if (res.firstError) setError(res.firstError);
    });
  }

  /** Runs a sync the command palette asked for, once the state has loaded. */
  function runPendingSync() {
    const mode = pendingAutoSync();
    const loaded = state();
    if (!mode || !loaded) return;
    setPendingAutoSync(false);
    if (loaded.signedInRead && loaded.selectedNotebookIds.length)
      void syncNow({ force: mode === "force", pullOnly: mode === "pull" });
  }
  // Settings may already be showing this section when a sync is requested.
  createEffect(
    () => pendingAutoSync(),
    () => runPendingSync(),
  );

  onSettled(() => {
    const off = itonox.oneNote.onDeviceCode((status) => setDeviceCode(status));
    void itonox.oneNote
      .getState()
      .then((loaded) => {
        setState(loaded);
        setConfig(loaded.config);
        setShowConfig(
          !loaded.config.sharePointOrigin || !loaded.config.clientId || !loaded.config.tenant,
        );
        runPendingSync();
      })
      .catch((err) => setError(errorMessage(err)));
    return () => {
      off();
    };
  });

  async function signIn(resource: "read" | "write") {
    await runAction(
      resource === "read"
        ? "Waiting for Microsoft sign-in (Read)…"
        : "Waiting for Microsoft sign-in…",
      async () => {
        const next = await itonox.oneNote.signIn(resource);
        setState(next);
        bumpOneNoteSync();
        if (!next.notebooks.length) {
          const discovered = await itonox.oneNote.discoverNotebooks();
          setState(discovered.state);
          if (discovered.errors.length) setError(discovered.errors[0]!);
        }
      },
    );
  }

  async function discover() {
    await runAction("Discovering SharePoint notebooks…", async () => {
      const discovered = await itonox.oneNote.discoverNotebooks();
      setState(discovered.state);
      if (discovered.errors.length) setError(discovered.errors[0]!);
    });
  }

  async function toggleNotebook(id: string) {
    const current = state();
    if (!current) return;
    const selected = current.selectedNotebookIds.includes(id)
      ? current.selectedNotebookIds.filter((item) => item !== id)
      : [...current.selectedNotebookIds, id];
    setState(await itonox.oneNote.selectNotebooks(selected));
  }

  async function saveConfig(event: SubmitEvent) {
    event.preventDefault();
    await runAction("Saving connection…", async () => {
      const next = await itonox.oneNote.saveConfig(config());
      setState(next);
      setConfig(next.config);
      setShowConfig(false);
    });
  }

  const activeDiff = createMemo(() => {
    const note = app.activeNote();
    oneNoteSyncVersion();
    if (!note?.oneNote || note.kind !== "canvas") return null;
    return diffSceneForOneNote(
      note.oneNote.pageId,
      app.getActiveScene().elements,
      note.oneNote.baselineText,
    );
  });
  const hasActiveEdits = () => {
    const diff = activeDiff();
    return (
      !!diff &&
      (diff.textEdits.length > 0 ||
        diff.newTextBoxes.length > 0 ||
        diff.fallbackElementIds.length > 0)
    );
  };

  async function pushActiveNote() {
    const note = app.activeNote();
    if (!note?.oneNote) return;
    await runAction("Syncing page to OneNote…", async () => {
      const scene = app.getActiveScene();
      const result = await pushOneNoteScene(note, scene);
      setPushResult(result);
      setState(await itonox.oneNote.getState());
      appendSyncLog("success", `Synced page to OneNote: ${result.name}`);
      app.setMessage(`Synced to OneNote: ${result.name}`);
      bumpOneNoteSync();
    });
  }
  return {
    state, setState, config, setConfig, showConfig, setShowConfig, deviceCode, busy, error,
    summary, pushResult, runAction, syncNow, signIn, discover, toggleNotebook, saveConfig,
    activeDiff, hasActiveEdits, pushActiveNote,
  };
}

export type OneNoteSettings = ReturnType<typeof createOneNoteSettings>;

/** OneNote sync card for the Settings page; state comes from `createOneNoteSettings`. */
export function OneNoteSettingsSection(props: { settings: OneNoteSettings }) {
  const app = useApp();
  const {
    state, setState, config, setConfig, showConfig, setShowConfig, deviceCode, busy, error,
    summary, pushResult, runAction, syncNow, signIn, discover, toggleNotebook, saveConfig,
    activeDiff, hasActiveEdits, pushActiveNote,
  } = props.settings;
  const shown = () => !!busy() || !!summary() || !!error();

  return (
    <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
      <div class="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
        <div class="flex items-center gap-3">
          <div class="grid size-[34px] flex-none place-items-center rounded-md bg-accent-soft text-accent">
            <Icon icon={Cloud} size={18} />
          </div>
          <div>
            <div class="inline-flex items-center gap-2">
              <h2 class="text-[13.5px] font-semibold">OneNote sync</h2>
              <span class="inline-flex items-center gap-1.5 rounded-full bg-field-hover px-2 py-px text-[11px] text-surface-muted">
                <span
                  class={cn("size-1.5 flex-none rounded-full", state()?.signedInRead ? "bg-success" : "bg-fg-faint")}
                />
                {state()?.signedInRead
                  ? state()!.signedInWrite
                    ? "Read & write"
                    : "Read only"
                  : "Signed out"}
              </span>
            </div>
            <p class="m-0 text-xs text-surface-muted">
              {formatLastSync(state()?.lastSyncedAt)} · Overwrites sections in place
            </p>
            <Show when={state()?.storageEncrypted === false}>
              <p class="text-[11px] text-warning">
                OS credential encryption is unavailable; sign-in lasts for this session only.
              </p>
            </Show>
          </div>
        </div>
        <div class="inline-flex items-center gap-2">
          <Show
            when={state()?.signedInRead}
            fallback={
              <Button
                variant="primary"
                size="sm"
                disabled={!!busy() || !state()?.config.sharePointOrigin}
                onClick={() => void signIn("write")}
              >
                Sign in
              </Button>
            }
          >
            <Show when={!state()?.signedInWrite}>
              <Button
                variant="outline"
                size="sm"
                disabled={!!busy()}
                onClick={() => void signIn("write")}
              >
                Enable write
              </Button>
            </Show>
            <Button
              variant="primary"
              size="sm"
              disabled={!!busy() || !state()?.selectedNotebookIds.length}
              onClick={() => void syncNow()}
            >
              <Icon icon={RefreshCw} size={13} class={busy() ? spin : ""} />
              Sync now
            </Button>
            <Button
              size="sm"
              disabled={!!busy()}
              onClick={() =>
                void runAction("Signing out…", async () => {
                  setState(await itonox.oneNote.signOut());
                  bumpOneNoteSync();
                })
              }
            >
              Sign out
            </Button>
          </Show>
        </div>
      </div>

      <Show when={deviceCode()}>
        {(code) => (
          <div class="border-t border-separator px-[18px] py-3 flex flex-wrap items-center justify-between gap-3 bg-field">
            <div>
              <p class="m-0 text-xs text-surface-muted">
                Open{" "}
                <a href={code().verificationUri} target="_blank" rel="noreferrer">
                  {code().verificationUri}
                </a>{" "}
                and paste this code (already copied to your clipboard):
              </p>
              <p class="mt-1 font-mono text-xl leading-[1.2] font-semibold tracking-[0.16em] select-text">{code().code}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => itonox.oneNote.cancelSignIn()}
            >
              Cancel
            </Button>
          </div>
        )}
      </Show>

      <Collapsible open={showConfig()} onOpenChange={(open) => setShowConfig(open)}>
        <CollapsibleTrigger class="group/collapse box-border flex w-full cursor-default items-center justify-between border-t border-separator bg-transparent px-[18px] py-[11px] text-xs font-medium text-surface-muted hover:bg-hover hover:text-surface-fg">
          <span>SharePoint connection</span>
          <span class="inline-flex items-center gap-2 text-xs text-surface-muted">
            <Show when={state()?.config.sharePointOrigin && !showConfig()}>
              <span>{state()!.config.sharePointOrigin.replace(/^https?:\/\//, "")}</span>
            </Show>
            <Icon icon={ChevronRight} size={14} class="transition-[rotate] duration-160 ease-out group-data-open/collapse:rotate-90" />
          </span>
        </CollapsibleTrigger>
        <CollapsiblePanel class="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-starting-style:h-0 data-ending-style:h-0">
          <form class="flex flex-col gap-3 border-t border-separator bg-field px-[18px] py-3.5" onSubmit={(event) => void saveConfig(event)}>
            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>SharePoint tenant URL</FieldLabel>
              <Input
                class={fieldInput}
                placeholder="https://contoso.sharepoint.com"
                value={config().sharePointOrigin}
                onValueChange={(sharePointOrigin) =>
                  setConfig({ ...config(), sharePointOrigin })
                }
              />
            </Field>
            <div class="grid grid-cols-2 gap-3 max-[560px]:grid-cols-1">
              <Field class={fieldClass}>
                <FieldLabel class={fieldLabel}>Entra Client ID</FieldLabel>
                <Input
                  class={fieldInput}
                  placeholder="Application (client) ID"
                  value={config().clientId}
                  onValueChange={(clientId) => setConfig({ ...config(), clientId })}
                />
              </Field>
              <Field class={fieldClass}>
                <FieldLabel class={fieldLabel}>Entra Tenant ID</FieldLabel>
                <Input
                  class={fieldInput}
                  placeholder="organizations"
                  value={config().tenant}
                  onValueChange={(tenant) => setConfig({ ...config(), tenant })}
                />
              </Field>
            </div>
            <div class="flex justify-end">
              <Button type="submit" variant="primary" size="sm" disabled={!!busy()}>
                Save connection
              </Button>
            </div>
          </form>
        </CollapsiblePanel>
      </Collapsible>

      <Show when={state()?.signedInRead ? state() : undefined}>
        {(current) => (
          <div class="border-t border-separator px-[18px] py-3">
            <div class="flex flex-wrap items-center justify-between gap-3 pb-2">
              <span class="text-xs font-medium text-surface-muted">Notebooks</span>
              <Button size="xs" disabled={!!busy()} onClick={() => void discover()}>
                Refresh list
              </Button>
            </div>
            <Show
              when={current().notebooks.length > 0}
              fallback={
                <p class="m-0 text-xs text-surface-muted">Click Refresh list to discover your SharePoint notebooks.</p>
              }
            >
              <div class="flex max-h-[190px] flex-col gap-0.5 overflow-y-auto">
                <For each={current().notebooks} keyed={(nb) => nb.id}>
                  {(nb) => (
                    <label class="flex cursor-default items-center justify-between gap-2.5 rounded-sm px-2.5 py-[7px] text-[13px] hover:bg-field">
                      <span class="min-w-0 truncate">{nb().name}</span>
                      <Checkbox
                        class={cn(checkbox, "m-0")}
                        checked={current().selectedNotebookIds.includes(nb().id)}
                        disabled={!!busy()}
                        onCheckedChange={() => void toggleNotebook(nb().id)}
                      >
                        <CheckboxIndicator class={checkboxIndicator}>
                          <Icon icon={Check} size={11} strokeWidth={3.5} />
                        </CheckboxIndicator>
                      </Checkbox>
                    </label>
                  )}
                </For>
              </div>
            </Show>
          </div>
        )}
      </Show>

      <Show when={app.activeNote()?.oneNote && activeDiff() ? activeDiff() : undefined}>
        {(diff) => (
          <div class="border-t border-separator px-[18px] py-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div class="font-medium">
                Open page: {app.activeNote()!.oneNote!.sectionName}
              </div>
              <div class="m-0 text-xs text-surface-muted">
                {diff().textEdits.length} text edits · {diff().newTextBoxes.length} new boxes ·{" "}
                {diff().fallbackElementIds.length} drawing elements
                {diff().unsupportedCount > 0 ? ` · ${diff().unsupportedCount} unsupported` : ""}
              </div>
              <Show when={pushResult()}>
                {(result) => <div class="mt-1 text-success">Synced to OneNote: {result().name}</div>}
              </Show>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy() || !state()?.signedInWrite || !hasActiveEdits()}
              onClick={() => void pushActiveNote()}
            >
              Sync page now
            </Button>
          </div>
        )}
      </Show>

      <Show when={shown()}>
        <div class="border-t border-separator px-[18px] py-3">
          <Show when={busy()}>
            <p class="m-0 text-xs text-surface-muted">{busy()}</p>
          </Show>
          <Show when={summary() && !busy()}>
            <p class="m-0 text-xs text-surface-muted">{summary()}</p>
          </Show>
          <Show when={error()}>
            <div class={alert("danger")} role="alert">
              {error()}
            </div>
          </Show>
        </div>
      </Show>
    </section>
  );
}
