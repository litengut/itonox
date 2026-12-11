/** @jsxImportSource @solidjs/web */
import { itonox } from "@itonox/core/bridge";
import type { ExtensionApp, SyncProvider, SyncStatus } from "@itonox/core/extensions";
import { diffSceneForOneNote } from "@itonox/ext-onenote-format";
import { Button } from "@itonox/ui/Button";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { spin } from "@itonox/ui/styles";
import { formatLastSync } from "@itonox/ui/time";
import { Cloud, RefreshCw, TriangleAlert } from "lucide";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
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

const dotColor: Record<SyncLogEntry["level"], string> = {
  info: "bg-fg-faint",
  success: "bg-success",
  error: "bg-danger",
};

/**
 * OneNote in the sidebar's sync footer. Call inside the extension's
 * activation, which owns the state, the clock and the effects created here.
 */
export function createOneNoteSyncProvider(app: ExtensionApp): SyncProvider {
  const [state, setState] = createSignal<OneNoteState>();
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
  const clock = setInterval(() => setNow(Date.now()), 30_000);
  onCleanup(() => clearInterval(clock));

  const openSettings = (close?: () => void) => {
    close?.();
    if (!app.settingsOpen()) app.openSettings("onenote");
  };

  async function runSyncAll(close?: () => void) {
    if (busyLabel()) return;
    const latest = await itonox.oneNote.getState().catch(() => state());
    if (!latest?.signedInRead || !latest.selectedNotebookIds.length) {
      openSettings(close);
      return;
    }
    setBusyLabel("Syncing all…");
    try {
      const res = await runFullOneNoteSync(syncContext(app), (label) => setBusyLabel(label));
      if (res.state) setState(res.state);
      setNow(Date.now());
      if (res.firstError) app.showMessage(res.firstError);
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", msg);
      app.showMessage(msg);
    } finally {
      setBusyLabel(null);
    }
  }

  async function runSyncCurrentNote() {
    const note = app.activeNote();
    if (busyLabel() || !note?.oneNote) return;
    setBusyLabel(`Syncing "${note.title}"…`);
    try {
      const res = await syncSingleNote(syncContext(app), (label) => setBusyLabel(label));
      if (res.state) setState(res.state);
      setNow(Date.now());
    } catch (err) {
      const msg = errorMessage(err);
      appendSyncLog("error", msg);
      app.showMessage(msg);
    } finally {
      setBusyLabel(null);
    }
  }

  const activeOneNote = () => app.activeNote()?.oneNote;
  const diffCountCache = new WeakMap<readonly unknown[], { baseline: unknown; count: number }>();
  const unsyncedCount = createMemo(() => {
    const note = app.activeNote();
    oneNoteSyncVersion();
    if (!note?.oneNote || note.kind !== "canvas") return 0;
    const cached = diffCountCache.get(note.elements);
    if (cached && cached.baseline === note.oneNote.baselineText) return cached.count;
    const diff = diffSceneForOneNote(note.oneNote.pageId, note.elements, note.oneNote.baselineText);
    const count =
      diff.textEdits.length + diff.newTextBoxes.length + diff.fallbackElementIds.length;
    diffCountCache.set(note.elements, { baseline: note.oneNote.baselineText, count });
    return count;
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
    const note = app.activeNote();
    const link = note?.oneNote;
    const lastSync = formatLastSync(link ? link.lastSyncedAt : state()?.lastSyncedAt, now());
    return {
      label: busy ?? (link && hasUnsynced() ? `Unsynced · ${lastSync}` : lastSync),
      title: link
        ? `${hasUnsynced() ? "Unsynced changes in " : ""}"${note!.title}" · OneNote · ${lastSync}`
        : "OneNote · Show sync log",
      icon: busy ? RefreshCw : Cloud,
      busy: !!busy,
      dot: hasUnsynced() && !busy ? "warning" : undefined,
    };
  });

  function Actions(props: { active: boolean; close: () => void }) {
    return (
      <>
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
    relevance: (note) => (note ? (note.oneNote ? 2 : 0) : state()?.signedInRead ? 2 : 0),
    status,
    sync: () => runSyncAll(),
    Actions,
    Details,
  };
}
