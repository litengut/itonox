/** @jsxImportSource @solidjs/web */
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
} from "@ui-sdk/solid/popover";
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
  GitBranch,
  MessageSquare,
  Moon,
  PanelLeft,
  RefreshCw,
  Settings,
  Sun,
  TriangleAlert,
  X,
} from "lucide";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { useApp } from "../src/app/context";
import type { Appearance, SidebarCollapsedStyle } from "../src/app/types";
import "../src/dialogs/dialogs.css";
import type { Note } from "../src/notes";
import { Button } from "../src/ui/Button";
import { Icon } from "../src/ui/Icon";
import { Kbd, shortcutLabel } from "../src/ui/Kbd";
import {
  appendSyncLog,
  clearSyncLog,
  errorMessage,
  formatLastSync,
  formatLogTime,
  renderFallbackElementPng,
  runFullOneNoteSync,
  syncLog,
  syncSingleNote,
  type OneNoteSyncContext,
} from "./syncActions";
import { pushNoteToOneNote } from "./sync";
import type {
  OneNoteConfig,
  OneNotePushResult,
  OneNoteSignInStatus,
  OneNoteState,
} from "./types";
import "./onenote.css";

function useSyncContext() {
  const app = useApp();
  return (): OneNoteSyncContext => ({
    getLatestNotes: app.latestNotes,
    activeNote: app.activeNote(),
    getActiveScene: app.getActiveScene,
    onCommitNotes: app.commit,
    onStatusMessage: app.setMessage,
    onSynced: app.bumpOneNoteSync,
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
    app.bumpOneNoteSync();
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
      const pushed = await pushNoteToOneNote(
        localNote,
        scene.elements,
        scene.files,
        (els, files) => renderFallbackElementPng(els, files, scene.background),
        (req) => window.itonox.oneNote.pushSection(req),
      );
      app.commit(
        app
          .latestNotes()
          .filter((n) => n.id !== v.remoteNote?.id)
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
          ),
      );
      open(localNote.id);
      appendSyncLog(
        "success",
        `Resolved conflict for "${localNote.title}" (kept local version & overwrote OneNote).`,
      );
      app.setMessage(`Resolved conflict: kept local "${localNote.title}" and updated OneNote.`);
      app.bumpOneNoteSync();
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
    app.bumpOneNoteSync();
  }

  return (
    <Show when={view()}>
      {(v) => (
        <div class="ox-conflict" role="alert">
          <div class="ox-conflict-copy">
            <Icon icon={TriangleAlert} size={15} class="ox-conflict-icon" />
            <div>
              <div class="ox-conflict-title">
                {v().isConflictCopy
                  ? "OneNote conflict copy (remote version)"
                  : "OneNote conflict detected (your local version)"}
              </div>
              <p class="ox-muted">{v().summary}</p>
            </div>
          </div>
          <div class="ox-conflict-actions">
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
  const [busyLabel, setBusyLabel] = createSignal<string | null>(null);
  const [logOpen, setLogOpen] = createSignal(false);
  const [now, setNow] = createSignal(Date.now());

  createEffect(
    () => app.oneNoteSyncVersion(),
    () => {
      void window.itonox.oneNote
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
    if (!app.settingsOpen()) app.openSettings();
  };

  async function runSyncAll() {
    if (busyLabel()) return;
    const latest = await window.itonox.oneNote.getState().catch(() => state());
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
    app.oneNoteSyncVersion();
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
  const hasUnsynced = () => {
    const link = activeOneNote();
    const note = app.activeNote();
    return (
      !!link &&
      !!note &&
      (unsyncedCount() > 0 ||
        (!!link.lastSyncedAt && note.updated > link.lastSyncedAt + 1000))
    );
  };
  const label = () => {
    const busy = busyLabel();
    if (busy) return busy;
    const note = app.activeNote();
    if (!note) return formatLastSync(state()?.lastSyncedAt, now());
    const link = note.oneNote;
    if (!link) return "Local note";
    return hasUnsynced()
      ? `Unsynced · ${formatLastSync(link.lastSyncedAt, now())}`
      : formatLastSync(link.lastSyncedAt, now());
  };

  return (
    <div class="ox-footer" aria-label="Sync status">
      <Popover open={logOpen()} onOpenChange={(open) => setLogOpen(open)}>
        <PopoverTrigger
          class="ox-footer-status"
          title={
            activeOneNote()
              ? `${hasUnsynced() ? "Unsynced changes in " : ""}"${app.activeNote()!.title}" · ${formatLastSync(activeOneNote()!.lastSyncedAt, now())}`
              : "Show sync log"
          }
        >
          <Show
            when={hasUnsynced() && !busyLabel()}
            fallback={
              <Icon icon={RefreshCw} size={12} class={busyLabel() ? "spin" : "ox-dim"} />
            }
          >
            <span class="ox-dot ox-dot-warn" aria-hidden="true" />
          </Show>
          <span class="ox-truncate">{label()}</span>
        </PopoverTrigger>
        <PopoverContent class="ox-log" side="top" align="start" sideOffset={8}>
          <div class="ox-log-head">
            <span>Sync</span>
            <Show when={syncLog().length > 0}>
              <Button size="xs" onClick={clearSyncLog}>
                Clear
              </Button>
            </Show>
          </div>
          <div class="ox-log-actions">
            <Show when={app.activeNote()?.oneNote}>
              <div class="ox-log-note">
                <div class="ox-log-note-copy">
                  <div class="ox-truncate ox-strong">{app.activeNote()!.title}</div>
                  <div class="ox-muted ox-small">
                    <Show when={hasUnsynced()}>
                      <span class="ox-warn">Unsynced changes · </span>
                    </Show>
                    {formatLastSync(activeOneNote()!.lastSyncedAt, now())}
                  </div>
                </div>
                <Button
                  size="xs"
                  variant={hasUnsynced() ? "primary" : "outline"}
                  disabled={!!busyLabel() || !state()?.signedInWrite}
                  onClick={() => void runSyncCurrentNote()}
                >
                  <Icon icon={RefreshCw} size={11} class={busyLabel() ? "spin" : ""} />
                  Sync this note
                </Button>
              </div>
            </Show>
            <Button
              size="sm"
              class="ox-log-all"
              disabled={!!busyLabel()}
              onClick={() => void runSyncAll()}
            >
              <span class="ox-inline">
                <Icon icon={RefreshCw} size={11} class={busyLabel() ? "spin" : ""} />
                Sync everything
              </span>
              <span class="ox-muted ox-small">{formatLastSync(state()?.lastSyncedAt, now())}</span>
            </Button>
          </div>
          <div class="ox-log-list">
            <Show when={busyLabel()}>
              <div class="ox-log-busy">
                <Icon icon={RefreshCw} size={11} class="spin" />
                <span class="ox-truncate">{busyLabel()}</span>
              </div>
            </Show>
            <Show
              when={syncLog().length > 0}
              fallback={
                <div class="ox-log-empty">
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
              <ul>
                <For each={syncLog()} keyed={(entry) => entry.id}>
                  {(entry) => (
                    <li>
                      <span class={`ox-dot ox-dot-${entry().level}`} aria-hidden="true" />
                      <div>
                        <p>{entry().message}</p>
                        <span class="ox-muted ox-small">{formatLogTime(entry().at)}</span>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </div>
        </PopoverContent>
      </Popover>
      <Button
        variant="ghost"
        size="icon-xs"
        class="ox-footer-gear"
        aria-label="Settings"
        aria-pressed={app.settingsOpen() ? "true" : "false"}
        title={`Settings (${shortcutLabel(".")})`}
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

function SectionHead(props: {
  icon: Parameters<typeof Icon>[0]["icon"];
  title: string;
  detail: string;
}) {
  return (
    <div class="ox-section-head">
      <div class="ox-section-icon">
        <Icon icon={props.icon} size={17} />
      </div>
      <div>
        <h2>{props.title}</h2>
        <p class="ox-muted">{props.detail}</p>
      </div>
    </div>
  );
}

/** Full-page Settings (OneNote, Git, appearance, hidden tags), shown in the content card. */
export function SettingsPage() {
  const app = useApp();
  const context = useSyncContext();
  const [state, setState] = createSignal<OneNoteState>();
  const [config, setConfig] = createSignal<OneNoteConfig>({
    clientId: "",
    tenant: "",
    sharePointOrigin: "",
  });
  const [showConfig, setShowConfig] = createSignal(false);
  const [hiddenDraft, setHiddenDraft] = createSignal("");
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

  async function syncNow() {
    await runAction("Syncing with OneNote…", async () => {
      const res = await runFullOneNoteSync(context(), (label) => setBusy(label));
      if (res.state) setState(res.state);
      setSummary(res.summary);
      if (res.firstError) setError(res.firstError);
    });
  }

  onSettled(() => {
    const off = window.itonox.oneNote.onDeviceCode((status) => setDeviceCode(status));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy() && !event.defaultPrevented) {
        if (document.querySelector('[data-slot="dialog-content"], [data-slot="popover-content"]'))
          return;
        event.preventDefault();
        app.closeSettings();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    void window.itonox.oneNote
      .getState()
      .then((loaded) => {
        setState(loaded);
        setConfig(loaded.config);
        setShowConfig(
          !loaded.config.sharePointOrigin || !loaded.config.clientId || !loaded.config.tenant,
        );
        if (app.settingsAutoSync() && loaded.signedInRead && loaded.selectedNotebookIds.length)
          void syncNow();
      })
      .catch((err) => setError(errorMessage(err)));
    return () => {
      off();
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  async function signIn(resource: "read" | "write") {
    await runAction(
      resource === "read"
        ? "Waiting for Microsoft sign-in (Read)…"
        : "Waiting for Microsoft sign-in (Write)…",
      async () => {
        const next = await window.itonox.oneNote.signIn(resource);
        setState(next);
        app.bumpOneNoteSync();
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
    const current = state();
    if (!current) return;
    const selected = current.selectedNotebookIds.includes(id)
      ? current.selectedNotebookIds.filter((item) => item !== id)
      : [...current.selectedNotebookIds, id];
    setState(await window.itonox.oneNote.selectNotebooks(selected));
  }

  async function saveConfig(event: SubmitEvent) {
    event.preventDefault();
    await runAction("Saving connection…", async () => {
      const next = await window.itonox.oneNote.saveConfig(config());
      setState(next);
      setConfig(next.config);
      setShowConfig(false);
    });
  }

  const activeDiff = createMemo(() => {
    const note = app.activeNote();
    app.oneNoteSyncVersion();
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
      const result = await pushNoteToOneNote(
        note,
        scene.elements,
        scene.files,
        (els, files) => renderFallbackElementPng(els, files, scene.background),
        (req) => window.itonox.oneNote.pushSection(req),
      );
      setPushResult(result);
      setState(await window.itonox.oneNote.getState());
      appendSyncLog("success", `Synced page to OneNote: ${result.name}`);
      app.setMessage(`Synced to OneNote: ${result.name}`);
      app.bumpOneNoteSync();
    });
  }

  function addHiddenTag() {
    const tag = hiddenDraft().trim().replace(/^#/, "").toLowerCase();
    setHiddenDraft("");
    if (!tag || app.hiddenOverviewTags().includes(tag)) return;
    app.setHiddenOverviewTags([...app.hiddenOverviewTags(), tag]);
  }

  const shown = () => !!busy() || !!summary() || !!error();

  const showSection = (section: string) =>
    app.settingsSection() === "all" || app.settingsSection() === section;

  return (
    <div class="ox-settings scroll-on-move">
      <div class="ox-settings-column">
        <header class="ox-settings-header">
          <div class="ox-inline">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Back"
              disabled={!!busy()}
              onClick={() => app.closeSettings()}
            >
              <Icon icon={ArrowLeft} size={16} />
            </Button>
            <div>
              <h1>Settings</h1>
              <p class="ox-muted">Sync notebooks with OneNote or Git and customize the workspace.</p>
            </div>
          </div>
          <Kbd>{shortcutLabel(".")}</Kbd>
        </header>

        <Show when={showSection("onenote")}>
        <section class="ox-card">
          <div class="ox-row">
            <div class="ox-section-head">
              <div class="ox-section-icon ox-section-icon-accent">
                <Icon icon={Cloud} size={18} />
              </div>
              <div>
                <div class="ox-inline">
                  <h2>OneNote sync</h2>
                  <span class="ox-chip">
                    <span
                      class={`ox-dot ${state()?.signedInRead ? "ox-dot-success" : "ox-dot-info"}`}
                    />
                    {state()?.signedInRead
                      ? state()!.signedInWrite
                        ? "Read & write"
                        : "Read only"
                      : "Signed out"}
                  </span>
                </div>
                <p class="ox-muted">
                  {formatLastSync(state()?.lastSyncedAt)} · Overwrites sections in place
                </p>
                <Show when={state()?.storageEncrypted === false}>
                  <p class="ox-warn ox-small">
                    OS credential encryption is unavailable; sign-in lasts for this session only.
                  </p>
                </Show>
              </div>
            </div>
            <div class="ox-inline">
              <Show
                when={state()?.signedInRead}
                fallback={
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!!busy() || !state()?.config.sharePointOrigin}
                    onClick={() => void signIn("read")}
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
                  <Icon icon={RefreshCw} size={13} class={busy() ? "spin" : ""} />
                  Sync now
                </Button>
                <Button
                  size="sm"
                  disabled={!!busy()}
                  onClick={() =>
                    void runAction("Signing out…", async () => {
                      setState(await window.itonox.oneNote.signOut());
                      app.bumpOneNoteSync();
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
              <div class="ox-block ox-device">
                <div>
                  <p class="ox-muted">
                    Open{" "}
                    <a href={code().verificationUri} target="_blank" rel="noreferrer">
                      {code().verificationUri}
                    </a>{" "}
                    and enter this code:
                  </p>
                  <p class="ox-code">{code().code}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.itonox.oneNote.cancelSignIn()}
                >
                  Cancel
                </Button>
              </div>
            )}
          </Show>

          <Collapsible open={showConfig()} onOpenChange={(open) => setShowConfig(open)}>
            <CollapsibleTrigger class="ox-collapse-trigger">
              <span>SharePoint connection</span>
              <span class="ox-inline ox-muted">
                <Show when={state()?.config.sharePointOrigin && !showConfig()}>
                  <span>{state()!.config.sharePointOrigin.replace(/^https?:\/\//, "")}</span>
                </Show>
                <Icon icon={ChevronRight} size={14} class="ox-chevron" />
              </span>
            </CollapsibleTrigger>
            <CollapsiblePanel class="ox-collapse-panel">
              <form class="ox-config" onSubmit={(event) => void saveConfig(event)}>
                <Field class="field">
                  <FieldLabel class="field-label">SharePoint tenant URL</FieldLabel>
                  <Input
                    class="field-input"
                    placeholder="https://contoso.sharepoint.com"
                    value={config().sharePointOrigin}
                    onValueChange={(sharePointOrigin) =>
                      setConfig({ ...config(), sharePointOrigin })
                    }
                  />
                </Field>
                <div class="ox-grid-2">
                  <Field class="field">
                    <FieldLabel class="field-label">Entra Client ID</FieldLabel>
                    <Input
                      class="field-input"
                      placeholder="Application (client) ID"
                      value={config().clientId}
                      onValueChange={(clientId) => setConfig({ ...config(), clientId })}
                    />
                  </Field>
                  <Field class="field">
                    <FieldLabel class="field-label">Entra Tenant ID</FieldLabel>
                    <Input
                      class="field-input"
                      placeholder="organizations"
                      value={config().tenant}
                      onValueChange={(tenant) => setConfig({ ...config(), tenant })}
                    />
                  </Field>
                </div>
                <div class="ox-end">
                  <Button type="submit" variant="primary" size="sm" disabled={!!busy()}>
                    Save connection
                  </Button>
                </div>
              </form>
            </CollapsiblePanel>
          </Collapsible>

          <Show when={state()?.signedInRead ? state() : undefined}>
            {(current) => (
              <div class="ox-block">
                <div class="ox-row ox-row-tight">
                  <span class="ox-label">Notebooks</span>
                  <Button size="xs" disabled={!!busy()} onClick={() => void discover()}>
                    Refresh list
                  </Button>
                </div>
                <Show
                  when={current().notebooks.length > 0}
                  fallback={
                    <p class="ox-muted">Click Refresh list to discover your SharePoint notebooks.</p>
                  }
                >
                  <div class="ox-notebooks">
                    <For each={current().notebooks} keyed={(nb) => nb.id}>
                      {(nb) => (
                        <label class="ox-notebook">
                          <span class="ox-truncate">{nb().name}</span>
                          <Checkbox
                            class="ctl-checkbox"
                            checked={current().selectedNotebookIds.includes(nb().id)}
                            disabled={!!busy()}
                            onCheckedChange={() => void toggleNotebook(nb().id)}
                          >
                            <CheckboxIndicator class="ctl-checkbox-indicator">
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
              <div class="ox-block ox-row">
                <div>
                  <div class="ox-strong">
                    Open page: {app.activeNote()!.oneNote!.sectionName}
                  </div>
                  <div class="ox-muted">
                    {diff().textEdits.length} text edits · {diff().newTextBoxes.length} new boxes ·{" "}
                    {diff().fallbackElementIds.length} drawing elements
                    {diff().unsupportedCount > 0 ? ` · ${diff().unsupportedCount} unsupported` : ""}
                  </div>
                  <Show when={pushResult()}>
                    {(result) => <div class="ox-success">Synced to OneNote: {result().name}</div>}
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
            <div class="ox-block">
              <Show when={busy()}>
                <p class="ox-muted">{busy()}</p>
              </Show>
              <Show when={summary() && !busy()}>
                <p class="ox-muted">{summary()}</p>
              </Show>
              <Show when={error()}>
                <div class="alert alert-danger" role="alert">
                  {error()}
                </div>
              </Show>
            </div>
          </Show>
        </section>
        </Show>

        <Show when={showSection("git")}>
        <section class="ox-card ox-row">
          <SectionHead
            icon={GitBranch}
            title="Git sync"
            detail="Back up local note files and conversations to a Git remote."
          />
          <div class="ox-inline">
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy()}
              onClick={() => void app.showGitSettings()}
            >
              Configure
            </Button>
            <Button
              size="sm"
              disabled={!!busy() || app.syncing()}
              onClick={() => void app.syncNotes()}
            >
              Sync Git
            </Button>
          </div>
        </section>
        </Show>

        <Show when={showSection("appearance")}>
        <section class="ox-card ox-row">
          <SectionHead
            icon={app.appearance() === "dark" ? Moon : Sun}
            title="Appearance"
            detail="Choose between light and dark workspace themes."
          />
          <SegmentedControl
            class="ox-segmented"
            aria-label="Appearance"
            value={app.appearance()}
            onValueChange={(value) => value && app.setAppearance(value as Appearance)}
          >
            <SegmentedControlIndicator class="ox-segmented-indicator" />
            <SegmentedControlItem class="ox-segmented-item" value="light">
              <Icon icon={Sun} size={12} />
              Light
            </SegmentedControlItem>
            <SegmentedControlItem class="ox-segmented-item" value="dark">
              <Icon icon={Moon} size={12} />
              Dark
            </SegmentedControlItem>
          </SegmentedControl>
        </section>
        </Show>

        <Show when={showSection("sidebar")}>
        <section class="ox-card ox-row">
          <SectionHead
            icon={PanelLeft}
            title="When collapsed"
            detail="Keep an icon rail, or hide the sidebar completely."
          />
          <SegmentedControl
            class="ox-segmented"
            aria-label="When collapsed"
            value={app.collapsedStyle()}
            onValueChange={(value) =>
              value && app.setCollapsedStyle(value as SidebarCollapsedStyle)
            }
          >
            <SegmentedControlIndicator class="ox-segmented-indicator" />
            <SegmentedControlItem class="ox-segmented-item" value="rail">
              Icon rail
            </SegmentedControlItem>
            <SegmentedControlItem class="ox-segmented-item" value="hidden">
              Hidden
            </SegmentedControlItem>
          </SegmentedControl>
        </section>

        <section class="ox-card ox-row">
          <SectionHead
            icon={PanelLeft}
            title="Compact mode"
            detail="Hide the sidebar until you move the pointer to the left edge."
          />
          <Switch
            class="ctl-switch"
            aria-label="Compact mode"
            checked={app.sidebarMode() === "compact"}
            onCheckedChange={(on) => app.setSidebarMode(on ? "compact" : "expanded")}
          >
            <SwitchThumb class="ctl-switch-thumb" />
          </Switch>
        </section>
        </Show>

        <Show when={showSection("claude")}>
        <section class="ox-card">
          <div class="ox-row">
            <SectionHead
              icon={MessageSquare}
              title="Claude"
              detail="Let Claude describe and tag your notes in the background."
            />
            <Button size="sm" variant="outline" onClick={() => app.showActivity()}>
              Show AI activity
            </Button>
          </div>
          <div class="ox-block ox-switches">
            <label class="ox-switch-row">
              <span>
                <span class="ox-strong">Automatic AI indexing</span>
                <span class="ox-muted ox-small ox-block-text">
                  Summarize changed notes so search can find them by meaning.
                </span>
              </span>
              <Switch
                class="ctl-switch"
                checked={app.autoIndex()}
                onCheckedChange={(on) => app.setAutoIndex(on)}
              >
                <SwitchThumb class="ctl-switch-thumb" />
              </Switch>
            </label>
            <label class="ox-switch-row">
              <span>
                <span class="ox-strong">Automatic AI tagging</span>
                <span class="ox-muted ox-small ox-block-text">
                  Add suggested tags to notes when they are indexed.
                </span>
              </span>
              <Switch
                class="ctl-switch"
                checked={app.autoTag()}
                onCheckedChange={(on) => app.setAutoTag(on)}
              >
                <SwitchThumb class="ctl-switch-thumb" />
              </Switch>
            </label>
          </div>
        </section>
        </Show>

        <Show when={showSection("tags")}>
        <section class="ox-card ox-stack">
          <SectionHead
            icon={EyeOff}
            title="Hidden tags"
            detail="Tags not shown on note cards in the All notes view."
          />
          <div class="ox-chips" role="group" aria-label="Hidden tags">
            <Show
              when={app.hiddenOverviewTags().length > 0}
              fallback={<span class="ox-muted">All tags are shown.</span>}
            >
              <For each={app.hiddenOverviewTags()}>
                {(tag) => (
                  <span class="ox-tag-chip">
                    {tag}
                    <button
                      type="button"
                      aria-label={`Show tag ${tag} in All notes`}
                      onClick={() =>
                        app.setHiddenOverviewTags(
                          app.hiddenOverviewTags().filter((item) => item !== tag),
                        )
                      }
                    >
                      <Icon icon={X} size={11} />
                    </button>
                  </span>
                )}
              </For>
            </Show>
          </div>
          <form
            class="ox-inline"
            onSubmit={(event) => {
              event.preventDefault();
              addHiddenTag();
            }}
          >
            <Input
              class="field-input ox-hide-input"
              value={hiddenDraft()}
              onValueChange={setHiddenDraft}
              placeholder="Tag to hide"
              aria-label="Tag to hide"
            />
            <Button type="submit" size="sm" variant="outline" disabled={!hiddenDraft().trim()}>
              Hide
            </Button>
          </form>
        </section>
        </Show>
      </div>
    </div>
  );
}
