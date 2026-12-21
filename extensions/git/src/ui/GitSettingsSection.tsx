/** @jsxImportSource @solidjs/web */
import { Button } from "@itonox/ui/Button";
import { readableError } from "@itonox/ui/errors";
import { Icon } from "@itonox/ui/Icon";
import { Select } from "@itonox/ui/Select";
import { alert, fieldInput, card } from "@itonox/ui/styles";
import { fullTime, relativeTime } from "@itonox/ui/time";
import { GitBranch } from "lucide";
import { createEffect, createSignal, Show } from "solid-js";
import type { GitState } from "../state";
import type { GitHubRepo } from "../types";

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

const newRepo = "\u0000new";

/** After GitHub sign-in: pick a repository or create one. */
function RepoPicker(props: { state: GitState }) {
  const git = props.state;
  const [repos, setRepos] = createSignal<GitHubRepo[] | null>(null);
  const [choice, setChoice] = createSignal(newRepo);
  const [name, setName] = createSignal("nox-notes");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  void git
    .repos()
    .then(setRepos)
    .catch((caught) => {
      setRepos([]);
      setError(readableError(caught));
    });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await git.connect(choice() === newRepo ? { create: name() } : { repo: choice() });
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form class="flex flex-col gap-2" onSubmit={submit}>
      <label class="text-xs font-medium">Repository</label>
      <Select
        label="Repository"
        class="w-full"
        value={choice()}
        disabled={busy() || !repos()}
        options={[
          { value: newRepo, label: "Create a new private repository…" },
          ...(repos() ?? []).map((repo) => ({
            value: repo.fullName,
            label: `${repo.fullName}${repo.private ? "" : " (public)"}`,
          })),
        ]}
        onChange={setChoice}
      />
      <Show when={choice() === newRepo}>
        <input
          class={fieldInput}
          value={name()}
          placeholder="nox-notes"
          required
          disabled={busy()}
          onInput={(event) => setName(event.currentTarget.value)}
        />
      </Show>
      <Show when={error()}>
        <div class={alert("danger")} role="alert">
          {error()}
        </div>
      </Show>
      <div class="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={busy()} onClick={() => void git.signOut()}>
          Sign out
        </Button>
        <Button type="submit" size="sm" variant="primary" disabled={busy() || !repos()}>
          {busy() ? "Connecting…" : "Use repository"}
        </Button>
      </div>
    </form>
  );
}

/** Any Git remote, authenticated by the system's SSH keys or credential helper. */
function RemoteForm(props: { state: GitState; close: () => void }) {
  const [remote, setRemote] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await props.state.connect({ remote: remote() });
      props.close();
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form class="flex flex-col gap-2" onSubmit={submit}>
      <label class="text-xs font-medium">Remote repository URL</label>
      <input
        class={fieldInput}
        value={remote()}
        placeholder="git@gitlab.com:you/notes.git"
        required
        disabled={busy()}
        onInput={(event) => setRemote(event.currentTarget.value)}
      />
      <p class="m-0 text-[11px] text-surface-muted">
        Works with GitLab, Codeberg, a server or a local path. Uses your SSH key or Git
        credential helper. Notes sync to the main branch.
      </p>
      <Show when={error()}>
        <div class={alert("danger")} role="alert">
          {error()}
        </div>
      </Show>
      <div class="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={busy()} onClick={props.close}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="primary" disabled={busy()}>
          {busy() ? "Connecting…" : "Connect"}
        </Button>
      </div>
    </form>
  );
}

/** The Git sync card in Settings: GitHub or any remote, then Sync now. */
export function GitSettingsSection(props: { state: GitState }) {
  const git = props.state;
  void git.refreshStatus();
  const [otherRemote, setOtherRemote] = createSignal(false);
  const connected = () => !!git.status()?.remote;
  const onGitHub = () => !!git.status()?.remote.startsWith("https://github.com/");
  const picking = () => !connected() && !!git.status()?.account;
  /** Synced with GitHub, but this build has no readable GitHub token. */
  const signedOut = () => onGitHub() && !git.status()?.account;
  createEffect(connected, (isConnected) => {
    if (isConnected) setOtherRemote(false);
  });
  const shortRemote = () =>
    git.status()?.remote.replace(/^https:\/\/github\.com\/|\.git$/g, "") ?? "";
  const gitDetail = () => {
    const status = git.status();
    if (signedOut()) return `GitHub · ${shortRemote()} · Sign in again to sync.`;
    if (connected())
      return onGitHub() ? `GitHub · ${shortRemote()}` : status!.remote;
    if (picking()) return `Signed in as ${status!.account}. Choose a repository.`;
    return "Back up notes and conversations to GitHub or any Git remote.";
  };
  const gitSummary = () => {
    const status = git.status();
    if (!connected() || !status) return "";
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
    <section class={card}>
      <div class="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
        <div class="min-w-0 flex-1">
          <SectionHead icon={GitBranch} title="Git sync" detail={gitDetail()} />
        </div>
        <div class="inline-flex items-center gap-2">
          <Show when={signedOut() && !git.signIn()}>
            <Button size="sm" variant="primary" onClick={() => void git.signInWithGitHub()}>
              Sign in with GitHub
            </Button>
          </Show>
          <Show when={connected() && git.signIn()}>
            <Button size="sm" variant="ghost" onClick={() => git.cancelSignIn()}>
              Cancel
            </Button>
          </Show>
          <Show when={connected()}>
            <Button
              size="sm"
              variant="ghost"
              disabled={git.syncing()}
              onClick={() => void git.disconnect()}
              title={onGitHub() ? "Choose another repository" : undefined}
            >
              {onGitHub() ? "Change repository" : "Disconnect"}
            </Button>
            <Button size="sm" disabled={git.syncing()} onClick={() => void git.sync()}>
              {git.syncing() ? "Syncing…" : "Sync now"}
            </Button>
          </Show>
          <Show when={!connected() && !picking() && !otherRemote()}>
            <Show
              when={git.signIn()}
              fallback={
                <>
                  <Button size="sm" variant="ghost" onClick={() => setOtherRemote(true)}>
                    Other Git remote…
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => void git.signInWithGitHub()}>
                    Sign in with GitHub
                  </Button>
                </>
              }
            >
              <Button size="sm" variant="ghost" onClick={() => git.cancelSignIn()}>
                Cancel
              </Button>
            </Show>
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
      <Show when={picking()}>
        <div class="border-t border-separator px-[18px] py-3">
          <RepoPicker state={git} />
        </div>
      </Show>
      <Show when={otherRemote() && !connected()}>
        <div class="border-t border-separator px-[18px] py-3">
          <RemoteForm state={git} close={() => setOtherRemote(false)} />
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
