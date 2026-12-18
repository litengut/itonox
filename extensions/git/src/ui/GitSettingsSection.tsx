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

/** The Git sync card in Settings: one GitHub sign-in button, then Sync now. */
export function GitSettingsSection(props: { state: GitState }) {
  const git = props.state;
  void git.refreshStatus();
  const signedIn = () => !!git.status()?.account && !!git.status()?.remote;
  const gitDetail = () =>
    signedIn()
      ? `Signed in as ${git.status()!.account} · private repository nox-notes`
      : "Back up notes and conversations to a private GitHub repository.";
  const gitSummary = () => {
    const status = git.status();
    if (!signedIn() || !status) return "";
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
          <SectionHead icon={GitBranch} title="GitHub sync" detail={gitDetail()} />
        </div>
        <div class="inline-flex items-center gap-2">
          <Show
            when={signedIn()}
            fallback={
              <Show
                when={git.signIn()}
                fallback={
                  <Button size="sm" variant="primary" onClick={() => void git.signInWithGitHub()}>
                    Sign in with GitHub
                  </Button>
                }
              >
                <Button size="sm" variant="ghost" onClick={() => git.cancelSignIn()}>
                  Cancel
                </Button>
              </Show>
            }
          >
            <Button size="sm" variant="ghost" disabled={git.syncing()} onClick={() => void git.signOut()}>
              Sign out
            </Button>
            <Button size="sm" disabled={git.syncing()} onClick={() => void git.sync()}>
              {git.syncing() ? "Syncing…" : "Sync now"}
            </Button>
          </Show>
        </div>
      </div>
      <Show when={git.signIn()}>
        <div class="flex flex-col gap-1 border-t border-separator px-[18px] py-3 text-xs">
          <p class="m-0 text-surface-muted">
            Enter this code on the GitHub page that opened ({git.signIn()!.url}):
          </p>
          <p class="m-0 font-mono text-lg font-semibold tracking-widest select-all">
            {git.signIn()!.userCode}
          </p>
        </div>
      </Show>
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
