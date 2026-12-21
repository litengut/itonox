import type { CoreServices } from "@itonox/core/extensions";
import { readableError } from "@itonox/ui/errors";
import { createEffect, createSignal, onCleanup } from "solid-js";
import { gitApi } from "./client";
import type { GitHubRepoChoice, GitHubSignIn, GitStatus } from "./types";

/** Commits run once edits pause, so a burst of typing becomes one commit. */
const autoCommitDelay = 30_000;
/** Unsynced notes are recounted a moment after edits settle. */
const statusDelay = 3_000;

/**
 * Git sync's renderer state: status, the settings dialog, automatic commits
 * and syncing. Create it inside the extension's activation; its timers stop
 * when the extension is turned off, so nothing commits while Git is off.
 */
export function createGitState(services: CoreServices) {
  const [status, setStatus] = createSignal<GitStatus | null>(null);

  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  let commitTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => {
    clearTimeout(statusTimer);
    clearTimeout(commitTimer);
  });

  async function refreshStatus() {
    clearTimeout(statusTimer);
    statusTimer = undefined;
    try {
      setStatus(await gitApi.invoke("status"));
    } catch {
      // Informational only; sync reports real failures.
    }
  }

  function scheduleAutoCommit() {
    if (status()?.autoCommit === false) return;
    clearTimeout(commitTimer);
    commitTimer = setTimeout(() => void autoCommit(), autoCommitDelay);
  }

  /** After notes are saved: commit once edits pause, and recount unsynced notes. */
  function onSaved() {
    scheduleAutoCommit();
    if (!status()?.remote) return;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => void refreshStatus(), statusDelay);
  }

  async function autoCommit() {
    commitTimer = undefined;
    // Sync commits on its own; try again after it if edits keep coming.
    if (services.library.busy()) return;
    try {
      if (!(await services.notes.saved())) return;
      const committed = await gitApi.invoke("auto-commit");
      if (committed) void refreshStatus();
    } catch (error) {
      // Quiet by design: a missing Git install shouldn't nag on every edit.
      console.warn("Automatic Git commit failed.", error);
    }
  }

  // Once the library has loaded: pick up edits a crash or forced quit left uncommitted.
  createEffect(
    () => services.library.ready(),
    (ready) => {
      if (ready) void refreshStatus().then(() => scheduleAutoCommit());
    },
  );

  /** The code to enter on GitHub while signing in; null otherwise. */
  const [signIn, setSignIn] = createSignal<GitHubSignIn | null>(null);

  /** Device sign-in: show a code, wait for approval, connect the notes repo, sync. */
  async function signInWithGitHub() {
    if (signIn()) return;
    try {
      setSignIn(await gitApi.invoke("sign-in"));
      const login = await gitApi.invoke("finish-sign-in");
      setSignIn(null);
      await refreshStatus();
      services.ui.message(
        status()?.remote
          ? `Signed in to GitHub as ${login}.`
          : `Signed in to GitHub as ${login}. Choose a repository.`,
      );
    } catch (error) {
      setSignIn(null);
      services.ui.message(readableError(error));
      void refreshStatus();
    }
  }

  function cancelSignIn() {
    setSignIn(null);
    void gitApi.invoke("cancel-sign-in");
  }

  /** Starts syncing with a remote, then runs the first sync. Throws for the form to show. */
  async function connect(choice: GitHubRepoChoice | { remote: string }) {
    if ("remote" in choice) await gitApi.invoke("use-remote", choice.remote);
    else await gitApi.invoke("connect", choice);
    await refreshStatus();
    await sync();
  }

  async function disconnect() {
    try {
      await gitApi.invoke("disconnect");
    } catch (error) {
      services.ui.message(readableError(error));
    }
    void refreshStatus();
  }

  async function signOut() {
    try {
      await gitApi.invoke("sign-out");
    } catch (error) {
      services.ui.message(readableError(error));
    }
    void refreshStatus();
  }

  /** Pulls and pushes the library; opens Settings to connect first when needed. */
  async function sync() {
    if (!services.library.ready() || services.library.busy()) return;
    try {
      if (!(await gitApi.invoke("status")).remote) {
        services.ui.openSettings("git");
        return;
      }
      await services.library.withLock(async () => {
        let message: string;
        try {
          message = (await gitApi.invoke("sync")).message;
        } catch (error) {
          message = readableError(error);
        }
        // A pull can succeed even if pushing fails: always reload the files
        // before editing resumes.
        await services.library.reload();
        services.ui.message(message);
      });
    } catch (error) {
      services.ui.message(readableError(error));
    } finally {
      void refreshStatus();
    }
  }

  return {
    status,
    refreshStatus,
    onSaved,
    signIn,
    signInWithGitHub,
    cancelSignIn,
    signOut,
    connect,
    disconnect,
    repos: () => gitApi.invoke("repos"),
    log: (options?: { noteId?: string; limit?: number }) => gitApi.invoke("log", options),
    sync,
    syncing: services.library.busy,
  };
}

export type GitState = ReturnType<typeof createGitState>;
