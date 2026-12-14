/** @jsxImportSource @solidjs/web */
import { readTags, withTags } from "@itonox/tags/properties/model";
import { itonox } from "@itonox/core/bridge";
import { diffSceneForOneNote } from "../format";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/solid/collapsible";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { Check, ChevronRight, Cloud, RefreshCw, TriangleAlert } from "lucide";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import type { ExtensionApp } from "@itonox/core/extensions";
import type { Note } from "@itonox/notes";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { cn } from "@itonox/ui/cn";
import {
  alert,
  checkbox,
  checkboxIndicator,
  field as fieldClass,
  fieldInput,
  fieldLabel,
  spin,
} from "@itonox/ui/styles";
import {
  appendSyncLog,
  applyOneNotePush,
  errorMessage,
  formatLastSync,
  pushOneNoteScene,
  runFullOneNoteSync,
  type OneNoteSyncContext,
} from "../syncActions";
import type {
  OneNoteConfig,
  OneNotePushResult,
  OneNoteSignInStatus,
  OneNoteState,
} from "@itonox/ext-onenote/types";

/** Bumped after every OneNote change, so views that read OneNote state refresh. */
const [syncVersion, setSyncVersion] = createSignal(0);
export const oneNoteSyncVersion = syncVersion;
export const bumpOneNoteSync = () => setSyncVersion((v) => v + 1);

export function syncContext(app: ExtensionApp): OneNoteSyncContext {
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
export { footerBusyLabel, setFooterBusyLabel };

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
    const isConflict = (n: Note) => readTags(n).includes("onenote-conflict");
    const isConflictCopy = isConflict(note);
    const counterpart = isConflictCopy
      ? notes.find(
          (n) =>
            n.id !== note.id &&
            !isConflict(n) &&
            (n.id === note.oneNote?.conflictOf ||
              (note.oneNote?.pageId && n.oneNote?.pageId === note.oneNote.pageId)),
        )
      : notes.find(
          (n) =>
            n.id !== note.id &&
            isConflict(n) &&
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
    const cleanTags = readTags(remoteNote).filter((t) => t !== "onenote-conflict");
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
                  ...withTags(n, cleanTags),
                  title: cleanTitle,
                  elements: remoteNote.elements,
                  files: remoteNote.files,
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
            ? { ...withTags(n, cleanTags), title: cleanTitle, oneNote: cleanLink }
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
              ...withTags(n, readTags(n).filter((t) => t !== "onenote-conflict")),
              title: n.title.replace(/\s*\(OneNote conflict\)$/i, " (Copy)"),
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
