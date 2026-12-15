/** @jsxImportSource @solidjs/web */
import { configure, intervals, preferences } from "../syncPreferences";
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
import { activeNoteOf } from "@itonox/core/extensions";
import { isKind } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import type { OneNoteServices } from "../actions";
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
  setListedSections,
  appendSyncLog,
  syncLog, clearSyncLog, formatLogTime,
  errorMessage,
  formatLastSync,
  syncSingleNote,
  runFullOneNoteSync,
  type OneNoteSyncContext,
} from "../syncActions";
import type {
  OneNoteConfig,
  OneNoteSignInStatus,
  OneNoteState,
} from "@itonox/ext-onenote/types";
import { oneNoteApi } from "../client";

/** Bumped after every OneNote change, so views that read OneNote state refresh. */
const [syncVersion, setSyncVersion] = createSignal(0);
export const oneNoteSyncVersion = syncVersion;
export const bumpOneNoteSync = () => setSyncVersion((v) => v + 1);

export function syncContext(services: OneNoteServices): OneNoteSyncContext {
  return {
    getLatestNotes: () => [...services.notes.latest()],
    get activeNote() { return activeNoteOf(services); },
    getActiveScene: services.canvas.activeScene,
    onCommitNotes: (notes) => {
      if (!services.library.ready() || services.library.busy()) throw new Error("Library unavailable. Retry sync.");
      services.notes.commit(notes, "sync");
    },
    saved: services.notes.saved,
    onReloadCanvas: services.canvas.reload,
    onStatusMessage: services.ui.message,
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
  services: Pick<OneNoteServices, "ui">,
  mode: Exclude<OneNoteAutoSync, false> = "sync",
) {
  setPendingAutoSync(mode);
  services.ui.openSettings("onenote");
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
export async function pullFromOneNote(services: OneNoteServices) {
  if (footerBusyLabel()) return;
  const latest = await oneNoteApi.invoke("state").catch(() => undefined);
  if (footerBusyLabel()) return;
  if (!latest?.signedInRead || !latest.selectedNotebookIds.length) {
    services.ui.message("Sign in to OneNote and choose notebooks to pull from.");
    services.ui.openSettings("onenote");
    return;
  }
  setFooterBusyLabel("Pulling from OneNote…");
  try {
    const res = await runFullOneNoteSync(syncContext(services), setFooterBusyLabel, {
      pullOnly: true,
    });
    if (res.firstError) services.ui.message(res.firstError);
  } catch (err) {
    const msg = errorMessage(err);
    appendSyncLog("error", msg);
    services.ui.message(msg);
  } finally {
    setFooterBusyLabel(null);
    bumpOneNoteSync();
  }
}

/** Connection, sign-in and sync state behind the OneNote Settings section. */
export function createOneNoteSettings(services: OneNoteServices) {
  const context = () => syncContext(services);
  const [state, setState] = createSignal<OneNoteState>();
  const [config, setConfig] = createSignal<OneNoteConfig>({
    clientId: "",
    tenant: "",
    sharePointOrigin: "",
  });
  const [showConfig, setShowConfig] = createSignal(false);
  const [deviceCode, setDeviceCode] = createSignal<OneNoteSignInStatus | null>(null);
  const busy = footerBusyLabel;
  const setBusy = setFooterBusyLabel;
  const [error, setError] = createSignal("");
  const [summary, setSummary] = createSignal("");

  async function runAction(label: string, fn: () => Promise<void>) {
    if (busy()) return;
    setBusy(label);
    setError("");
    setSummary("");
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
      appendSyncLog("error", errorMessage(err));
    } finally {
      bumpOneNoteSync();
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
    const off = oneNoteApi.on<OneNoteSignInStatus>("device-code", (status) => setDeviceCode(status));
    void oneNoteApi
      .invoke("state")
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

  createEffect(
    () => oneNoteSyncVersion(),
    version => {
      if (!version || !state()) return;
      void oneNoteApi.invoke("state").then(next => {
        if (version === oneNoteSyncVersion()) setState(next);
      }).catch(err => setError(errorMessage(err)));
    },
  );

  async function signIn(resource: "read" | "write") {
    await runAction(
      resource === "read"
        ? "Waiting for Microsoft sign-in (Read)…"
        : "Waiting for Microsoft sign-in…",
      async () => {
        const next = await oneNoteApi.invoke("sign-in", resource);
        setState(next);
        if (!next.notebooks.length) {
          const discovered = await oneNoteApi.invoke("discover");
          setState(discovered.state);
          if (discovered.errors.length) setError(discovered.errors[0]!);
        }
      },
    );
  }

  async function discover() {
    await runAction("Discovering SharePoint notebooks…", async () => {
      const discovered = await oneNoteApi.invoke("discover");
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
    await runAction("Updating notebooks…", async () => {
      setState(await oneNoteApi.invoke("select", selected));
      setListedSections([]);
    });
  }

  async function saveConfig(event: SubmitEvent) {
    event.preventDefault();
    await runAction("Saving connection…", async () => {
      const next = await oneNoteApi.invoke("save-config", config());
      setState(next);
      setConfig(next.config);
      setShowConfig(false);
    });
  }

  const activeDiff = createMemo(() => {
    const note = activeNoteOf(services);
    oneNoteSyncVersion();
    const link = note ? prop(note, "onenote:link") : undefined;
    if (!note || !link || !isKind(note, "canvas")) return null;
    return diffSceneForOneNote(
      link.pageId,
      services.canvas.activeScene().elements,
      link.baselineText,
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
    const note = activeNoteOf(services);
    if (!note || !prop(note, "onenote:link")) return;
    await runAction("Syncing page to OneNote…", async () => {
      const result = await syncSingleNote(context(), setBusy);
      if (result.state) setState(result.state);
      setSummary(result.summary);
    });
  }
  return {
    state, setState, config, setConfig, showConfig, setShowConfig, deviceCode, busy, error,
    summary, runAction, syncNow, signIn, discover, toggleNotebook, saveConfig,
    activeDiff, hasActiveEdits, pushActiveNote,
  };
}

export type OneNoteSettings = ReturnType<typeof createOneNoteSettings>;

/** OneNote sync card for the Settings page; state comes from `createOneNoteSettings`. */
export function OneNoteSettingsSection(props: {
  services: OneNoteServices;
  settings: OneNoteSettings;
}) {
  const {
    state, setState, config, setConfig, showConfig, setShowConfig, deviceCode, busy, error,
    summary, runAction, syncNow, signIn, discover, toggleNotebook, saveConfig,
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
        <div class="inline-flex flex-wrap items-center gap-2">
          <Show
            when={state()?.signedInRead}
            fallback={
              <>
                <Button size="sm" disabled={!!busy() || !state()?.config.sharePointOrigin}
                  onClick={() => void signIn("read")}>
                  Sign in read-only
                </Button>
                <Button variant="primary" size="sm" disabled={!!busy() || !state()?.config.sharePointOrigin}
                  onClick={() => void signIn("write")}>
                  Sign in with write access
                </Button>
              </>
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
            <Button size="sm" disabled={!!busy() || !state()?.selectedNotebookIds.length}
              title="Download changes without uploading local edits" onClick={() => void syncNow({ pullOnly: true })}>
              Pull
            </Button>
            <Button size="sm" disabled={!!busy() || !state()?.selectedNotebookIds.length}
              title="Upload edits and recheck every section, including unchanged sections" onClick={() => void syncNow({ force: true })}>
              Force sync
            </Button>
            <Button
              size="sm"
              disabled={!!busy()}
              onClick={() =>
                void runAction("Signing out…", async () => {
                  setState(await oneNoteApi.invoke("sign-out"));
                  setListedSections([]);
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
              onClick={() => void oneNoteApi.invoke("cancel-sign-in")}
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

      <Show when={(() => { const n = activeNoteOf(props.services); return n && prop(n, "onenote:link") && activeDiff() ? activeDiff() : undefined; })()}>
        {(diff) => (
          <div class="border-t border-separator px-[18px] py-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div class="font-medium">
                Open page: {prop(activeNoteOf(props.services)!, "onenote:link")!.sectionName}
              </div>
              <div class="m-0 text-xs text-surface-muted">
                {diff().textEdits.length} text edits · {diff().newTextBoxes.length} new boxes ·{" "}
                {diff().fallbackElementIds.length} drawing elements
                {diff().unsupportedCount > 0 ? ` · ${diff().unsupportedCount} unsupported` : ""}
              </div>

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

      <div class="flex flex-col gap-3 border-t border-separator px-[18px] py-3 text-xs">
        <h3 class="font-medium">Automatic sync</h3>
        <label class="flex items-center justify-between gap-3">
          Sync interval
          <select class="rounded-sm bg-field px-2 py-1.5" value={String(preferences().minutes)}
            onChange={event => {
              const minutes = intervals.find(value => value === Number(event.currentTarget.value));
              if (minutes !== undefined) configure({ minutes });
            }}>
            <option value="0">Off</option>
            <option value="5">Every 5 minutes</option>
            <option value="15">Every 15 minutes</option>
            <option value="30">Every 30 minutes</option>
            <option value="60">Every hour</option>
          </select>
        </label>
        <label class="flex items-center justify-between gap-3">
          Automatic sync mode
          <select class="rounded-sm bg-field px-2 py-1.5" value={preferences().pullOnly ? "pull" : "both"}
            onChange={event => configure({ pullOnly: event.currentTarget.value === "pull" })}>
            <option value="pull">Pull only</option>
            <option value="both">Two-way</option>
          </select>
        </label>
        <label class="flex items-center justify-between gap-3">
          Sync on startup
          <input type="checkbox" checked={preferences().startup}
            onChange={event => configure({ startup: event.currentTarget.checked })} />
        </label>
        <label class="flex items-center justify-between gap-3">
          <span>Upload edits on save
            <span class="block text-surface-muted">Requires two-way mode and write access. Runs independently of the interval.</span>
          </span>
          <input type="checkbox" disabled={preferences().pullOnly || !state()?.signedInWrite}
            checked={preferences().pushOnSave}
            onChange={event => configure({ pushOnSave: event.currentTarget.checked })} />
        </label>
        <label class="flex items-center justify-between gap-3">
          Show background sync notifications
          <input type="checkbox" checked={preferences().notify}
            onChange={event => configure({ notify: event.currentTarget.checked })} />
        </label>
        <p class="m-0 text-surface-muted">Applies to selected notebooks while the app is running. Manual sync uses your account permissions.</p>
      </div>
      <details class="border-t border-separator px-[18px] py-3 text-xs">
        <summary class="font-medium">Sync log ({syncLog().length})</summary>
        <Show when={syncLog().length} fallback={<p>No sync activity yet.</p>}>
          <div class="mt-2 max-h-48 overflow-y-auto">
            <For each={syncLog()} keyed={item => item.id}>
              {item => <p class={cn("my-1 wrap-anywhere", item().level === "error" && "text-danger")}>
                <span class="text-surface-muted">{formatLogTime(item().at)} · </span>{item().message}
              </p>}
            </For>
          </div>
          <Button size="xs" onClick={clearSyncLog}>Clear log</Button>
        </Show>
      </details>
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
