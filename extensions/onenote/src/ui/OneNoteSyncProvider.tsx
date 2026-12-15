/** @jsxImportSource @solidjs/web */
import { activeNoteOf, type SyncProvider, type SyncStatus } from "@itonox/core/extensions";
import type { OneNoteServices } from "../actions";
import { noteTitle } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import { Button } from "@itonox/ui/Button";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { spin } from "@itonox/ui/styles";
import { formatLastSync } from "@itonox/ui/time";
import { Cloud, RefreshCw, TriangleAlert } from "lucide";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { unsyncedChangeCount } from "../sync";
import type { OneNoteState } from "../types";
import {
  appendSyncLog,
  clearSyncLog,
  errorMessage,
  formatLogTime,
  runFullOneNoteSync,
  syncLog,
  syncSingleNote,
  type SyncLogEntry,
} from "../syncActions";
import {
  footerBusyLabel as busyLabel,
  oneNoteSyncVersion,
  setFooterBusyLabel as setBusyLabel,
  syncContext,
} from "./OneNoteUI";
import { oneNoteApi } from "../client";

const dotColor: Record<SyncLogEntry["level"], string> = {
  info: "bg-fg-faint",
  success: "bg-success",
  error: "bg-danger",
};

/**
 * OneNote in the sidebar's sync footer. Call inside the extension's
 * activation, which owns the state, the clock and the effects created here.
 */
export function createOneNoteSyncProvider(services: OneNoteServices): SyncProvider {
  const [state, setState] = createSignal<OneNoteState>();
  const [now, setNow] = createSignal(Date.now());

  createEffect(
    () => oneNoteSyncVersion(),
    () => {
      void oneNoteApi
        .invoke("state")
        .then((loaded) => setState(loaded))
        .catch(() => {});
    },
  );
  const clock = setInterval(() => setNow(Date.now()), 30_000);
  onCleanup(() => clearInterval(clock));

  const openSettings = (close?: () => void) => {
    close?.();
    if (!services.ui.settingsOpen()) services.ui.openSettings("onenote");
  };

  async function runSyncAll(close?: () => void) {
    if (busyLabel()) return;
    const latest = await oneNoteApi.invoke("state").catch(() => state());
    if (busyLabel()) return;
    if (!latest?.signedInRead || !latest.selectedNotebookIds.length) {
      openSettings(close);
      return;
    }
    setBusyLabel("Syncing all…");
    try {
      const res = await runFullOneNoteSync(syncContext(services), (label) => setBusyLabel(label));
      if (res.state) setState(res.state);
      setNow(Date.now());
      if (res.firstError) services.ui.message(res.firstError);
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", msg);
      services.ui.message(msg);
    } finally {
      setBusyLabel(null);
    }
  }

  async function runSyncCurrentNote() {
    const note = activeNoteOf(services);
    if (busyLabel() || !note || !prop(note, "onenote:link")) return;
    setBusyLabel(`Syncing "${noteTitle(note)}"…`);
    try {
      const res = await syncSingleNote(syncContext(services), (label) => setBusyLabel(label));
      if (res.state) setState(res.state);
      setNow(Date.now());
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", msg);
      services.ui.message(msg);
    } finally {
      setBusyLabel(null);
    }
  }

  const activeOneNote = () => {
    const note = activeNoteOf(services);
    return note ? prop(note, "onenote:link") : undefined;
  };
  const unsyncedCount = createMemo(() => {
    const note = activeNoteOf(services);
    oneNoteSyncVersion();
    return note ? unsyncedChangeCount(note) : 0;
  });
  /**
   * Unsynced means sync has something to upload: the same diff that sync
   * pushes. Not `note.updated` after `lastSyncedAt`: tags, titles, AI tagging
   * and edits sync can't upload bump that too, and since a sync that uploads
   * nothing leaves `lastSyncedAt` alone, the note stayed "Unsynced" for good.
   */
  const hasUnsynced = () => !!activeOneNote() && unsyncedCount() > 0;

  const status = createMemo((): SyncStatus => {
    const busy = busyLabel();
    const note = activeNoteOf(services);
    const link = note ? prop(note, "onenote:link") : undefined;
    const lastSync = formatLastSync(link ? link.lastSyncedAt : state()?.lastSyncedAt, now());
    return {
      label: busy ?? (link && hasUnsynced() ? `Unsynced · ${lastSync}` : lastSync),
      title: link && note
        ? `${hasUnsynced() ? "Unsynced changes in " : ""}"${noteTitle(note)}" · OneNote · ${lastSync}`
        : "OneNote · Show sync log",
      icon: busy ? RefreshCw : Cloud,
      busy: !!busy,
      dot: hasUnsynced() && !busy ? "warning" : undefined,
    };
  });

  function Actions(props: { active: boolean; close: () => void }) {
    return (
      <>
        <Show when={activeOneNote()}>
          <div class="flex items-center justify-between gap-2 rounded-sm bg-field px-2 py-1.5">
            <div class="min-w-0">
              <div class="min-w-0 truncate font-medium">{noteTitle(activeNoteOf(services)!)}</div>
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
                  onClick={() => openSettings(props.close)}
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
          onClick={() => void runSyncAll(props.close)}
        >
          <span class="inline-flex items-center gap-2">
            <Icon icon={RefreshCw} size={11} class={busyLabel() ? spin : ""} />
            {props.active ? "Sync everything" : "Sync OneNote"}
          </span>
          <span class="m-0 text-[11px] text-fg-muted">
            {formatLastSync(state()?.lastSyncedAt, now())}
          </span>
        </Button>
      </>
    );
  }

  function Details(props: { close: () => void }) {
    return (
      <div class="max-h-[220px] overflow-y-auto p-1.5">
        <Show when={syncLog().length > 0}>
          <div class="flex items-center justify-between px-1.5 pb-1 text-[11px] font-medium text-fg-muted">
            <span>OneNote sync log</span>
            <Button size="xs" onClick={clearSyncLog}>
              Clear
            </Button>
          </div>
        </Show>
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
            <Button
              size="xs"
              variant="outline"
              class="flex-none"
              onClick={() => openSettings(props.close)}
            >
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
                    <Button size="xs" variant="outline" onClick={() => openSettings(props.close)}>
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
                  <span
                    class={cn("mt-[5px] size-1.5 flex-none rounded-full", dotColor[entry().level])}
                    aria-hidden="true"
                  />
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
    );
  }

  return {
    id: "onenote",
    label: "OneNote",
    // Speaks for notes linked to a OneNote page, and for the library once signed in.
    relevance: (note) => (note ? (prop(note, "onenote:link") ? 2 : 0) : state()?.signedInRead ? 2 : 0),
    status,
    sync: () => runSyncAll(),
    Actions,
    Details,
  };
}
