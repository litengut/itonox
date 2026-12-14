/** @jsxImportSource @solidjs/web */
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { alert } from "@itonox/ui/styles";
import { fullTime, relativeTime } from "@itonox/ui/time";
import { GitBranch } from "lucide";
import { Show } from "solid-js";
import type { GitState } from "../state";

function SectionHead(props: {
  icon: Parameters<typeof Icon>[0]["icon"];
  title: string;
  detail: string;
}) {
  return (
    <div class="flex items-center gap-3">
      <div class="grid size-[34px] flex-none place-items-center rounded-md bg-field-hover text-surface-muted">
        <Icon icon={props.icon} size={17} />
      </div>
      <div>
        <h2 class="text-[13.5px] font-semibold">{props.title}</h2>
        <p class="m-0 text-xs text-surface-muted">{props.detail}</p>
      </div>
    </div>
  );
}

/** The Git sync card in Settings: remote, last sync, and Sync now. */
export function GitSettingsSection(props: { state: GitState }) {
  const git = props.state;
  void git.refreshStatus();
  const gitDetail = () => {
    const status = git.status();
    if (!status?.remote)
      return status?.autoCommit
        ? "Committing changes locally. Add a remote to back them up."
        : "Back up note files and conversations to a Git remote.";
    return `${status.remote} · ${status.branch}${
      status.autoCommit ? " · commits automatically" : ""
    }`;
  };
  const gitSummary = () => {
    const status = git.status();
    if (!status?.remote) return "";
    const parts = [
      status.lastSyncedAt
        ? `Last synced ${relativeTime(status.lastSyncedAt, Date.now())}`
        : "Not synced yet",
    ];
    if (status.pending)
      parts.push(`${status.pending} unsynced ${status.pending === 1 ? "note" : "notes"}`);
    return parts.join(" · ");
  };

  return (
    <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
      <div class="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
        <div class="min-w-0 flex-1">
          <SectionHead icon={GitBranch} title="Git sync" detail={gitDetail()} />
        </div>
        <div class="inline-flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={git.syncing()}
            onClick={() => void git.showSettings()}
          >
            {git.status()?.remote ? "Configure" : "Set up…"}
          </Button>
          <Show when={git.status()?.remote}>
            <Button
              size="sm"
              disabled={git.syncing()}
              onClick={() => void git.sync()}
            >
              {git.syncing() ? "Syncing…" : "Sync now"}
            </Button>
          </Show>
        </div>
      </div>
      <Show when={gitSummary() || git.status()?.lastError}>
        <div class="flex flex-col gap-2 border-t border-separator px-[18px] py-3">
          <Show when={gitSummary()}>
            <p
              class="m-0 text-xs text-surface-muted"
              title={
                git.status()?.lastSyncedAt
                  ? fullTime(git.status()!.lastSyncedAt!)
                  : undefined
              }
            >
              {gitSummary()}
            </p>
          </Show>
          <Show when={git.status()?.lastError}>
            <div class={alert("danger")} role="alert">
              Last sync failed: {git.status()?.lastError}
            </div>
          </Show>
        </div>
      </Show>
    </section>
  );
}
