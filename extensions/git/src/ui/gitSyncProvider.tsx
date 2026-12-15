/** @jsxImportSource @solidjs/web */
import { activeNoteOf, type CoreServices, type SyncProvider, type SyncStatus } from "@itonox/core/extensions";
import { noteTitle } from "@itonox/core/notes";
import type { GitState } from "../state";
import type { GitLogEntry } from "../types";
import { Button } from "@itonox/ui/Button";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { spin } from "@itonox/ui/styles";
import { formatLastSync, fullTime, relativeTime } from "@itonox/ui/time";
import { GitBranch, RefreshCw } from "lucide";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";

/** Git in the sidebar's sync footer. Call inside the extension's activation, which owns its clock. */
export function createGitSyncProvider(services: CoreServices, state: GitState): SyncProvider {
  const [now, setNow] = createSignal(Date.now());
  const clock = setInterval(() => setNow(Date.now()), 30_000);
  onCleanup(() => clearInterval(clock));

  const git = () => state.status();
  const lastSync = () => formatLastSync(git()?.lastSyncedAt ?? undefined, now());
  const noteUnsynced = () => {
    const note = activeNoteOf(services);
    return !!note && !!git()?.remote && !!git()?.pendingIds.includes(note.id);
  };
  const unsynced = () =>
    !!git()?.remote && (activeNoteOf(services) ? noteUnsynced() : !!git()?.pending);

  const label = () => {
    if (state.syncing()) return "Syncing with Git…";
    const status = git();
    if (!status?.remote) return activeNoteOf(services) ? "Local note" : "Git not set up";
    if (status.lastError) return "Git sync failed";
    if (activeNoteOf(services)) return noteUnsynced() ? `Unsynced · ${lastSync()}` : lastSync();
    return status.pending ? `${status.pending} unsynced · ${lastSync()}` : lastSync();
  };
  const title = () => {
    const status = git();
    if (!status?.remote) return "Git sync isn’t set up. Click for options.";
    if (status.lastError) return `Git sync failed: ${status.lastError}`;
    const note = activeNoteOf(services);
    const subject = note ? `"${noteTitle(note) || "Untitled"}"` : "Notes";
    return `${unsynced() ? "Unsynced changes · " : ""}${subject} · Git ${status.branch} · ${lastSync()}`;
  };

  const status = createMemo(
    (): SyncStatus => ({
      label: label(),
      title: title(),
      icon: state.syncing() ? RefreshCw : GitBranch,
      busy: state.syncing(),
      dot: state.syncing()
        ? undefined
        : git()?.lastError
          ? "danger"
          : unsynced()
            ? "warning"
            : undefined,
    }),
  );

  function Actions(props: { active: boolean; close: () => void }) {
    return (
      <Show when={props.active}>
        <div class="flex items-center justify-between gap-2 rounded-sm bg-field px-2 py-1.5">
          <div class="min-w-0">
            <div class="flex min-w-0 items-center gap-1.5 font-medium">
              <Icon icon={GitBranch} size={11} class="flex-none opacity-75" />
              <span class="truncate">
                {activeNoteOf(services) ? noteTitle(activeNoteOf(services)!) || "Untitled" : "Git sync"}
              </span>
            </div>
            <div class="m-0 text-[11px] text-fg-muted">
              <Show
                when={git()?.remote}
                fallback={
                  git()?.autoCommit ? "Committed locally · no remote" : "Git sync isn’t set up"
                }
              >
                <Show when={git()?.lastError}>
                  <span class="text-danger">Last sync failed · </span>
                </Show>
                <Show when={unsynced() && !git()?.lastError}>
                  <span class="text-warning">
                    {activeNoteOf(services) ? "Unsynced changes · " : `${git()!.pending} unsynced · `}
                  </span>
                </Show>
                {lastSync()} · {git()!.branch}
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
                  props.close();
                  void state.showSettings();
                }}
              >
                Set up
              </Button>
            }
          >
            <Button
              size="xs"
              variant={unsynced() ? "primary" : "outline"}
              disabled={state.syncing() || !services.library.ready()}
              onClick={() => {
                props.close();
                void state.sync();
              }}
            >
              <Icon icon={RefreshCw} size={11} class={state.syncing() ? spin : ""} />
              Sync Git
            </Button>
          </Show>
        </div>
        <Show when={git()?.lastError}>
          <p class="m-0 px-1 text-[11px] break-words text-danger">{git()!.lastError}</p>
        </Show>
      </Show>
    );
  }

  /** The open note's commits, or the library's. */
  function Details() {
    const [log, setLog] = createSignal<GitLogEntry[]>([]);
    const [loading, setLoading] = createSignal(false);
    let request = 0;
    createEffect(
      () =>
        `${activeNoteOf(services)?.id ?? ""}|${git()?.lastSyncedAt ?? ""}|${git()?.pending ?? ""}|${state.syncing()}`,
      () => {
        const current = ++request;
        const noteId = activeNoteOf(services)?.id;
        setLoading(true);
        void state
          .log({ noteId, limit: 40 })
          .then((entries) => {
            if (current === request) setLog(entries);
          })
          .catch(() => {
            if (current === request) setLog([]);
          })
          .finally(() => {
            if (current === request) setLoading(false);
          });
      },
    );
    return (
      <div class="max-h-[260px] overflow-y-auto p-1.5">
        <div class="flex items-center justify-between px-1.5 pb-1 text-[11px] font-medium text-fg-muted">
          <span>{activeNoteOf(services) ? "History of this note" : "Library history"}</span>
          <Show when={loading()}>
            <Icon icon={RefreshCw} size={10} class={spin} />
          </Show>
        </div>
        <Show
          when={log().length > 0}
          fallback={
            <p class="m-0 px-2 py-3.5 text-center text-xs text-fg-muted">
              {loading()
                ? "Loading history…"
                : git()?.autoCommit || git()?.remote
                  ? "No commits yet. Edits are committed shortly after you stop typing."
                  : "No Git history. Turn on automatic commits in Git sync settings."}
            </p>
          }
        >
          <ul class="flex flex-col gap-0.5">
            <For each={log()} keyed={(entry) => entry.hash}>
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
    );
  }

  return {
    id: "git",
    label: "Git",
    // Every note is in Git; for the library, only once a remote is set up.
    relevance: (note) => (note || state.status()?.remote ? 1 : 0),
    status,
    sync: () => state.sync(),
    Actions,
    Details,
  };
}
