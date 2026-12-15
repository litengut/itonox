import type { CoreServices } from "@itonox/core/extensions";
import { readableError } from "@itonox/ui/errors";
import { createEffect, createSignal, onCleanup } from "solid-js";
import { gitApi } from "./client";
import type { GitRemote, GitSettings, GitStatus } from "./types";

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
  /** The settings being edited in the Git dialog; null when it is closed. */
  const [form, setForm] = createSignal<GitSettings | null>(null);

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

  async function showSettings() {
    try {
      setForm(await gitApi.invoke("settings"));
    } catch (error) {
      services.ui.message(readableError(error));
    }
  }

  async function saveSettings(settings: GitSettings) {
    try {
      await gitApi.invoke("configure", settings);
    } catch (error) {
      throw new Error(readableError(error));
    }
    setForm(null);
    void refreshStatus();
    services.ui.message(
      settings.remote.trim()
        ? "Git settings saved. Use Sync notes with Git to sync."
        : settings.autoCommit
          ? "Git settings saved. Changes are committed locally."
          : "Git sync is disabled.",
    );
  }

  /** Pulls and pushes the library; asks for a remote first when none is set. */
  async function sync() {
    if (!services.library.ready() || services.library.busy()) return;
    try {
      const settings = await gitApi.invoke("settings");
      if (!settings.remote) {
        setForm(settings);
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
    form,
    showSettings,
    closeSettings: () => setForm(null),
    saveSettings,
    test: (settings: GitRemote) => gitApi.invoke("test", settings),
    log: (options?: { noteId?: string; limit?: number }) => gitApi.invoke("log", options),
    sync,
    syncing: services.library.busy,
  };
}

export type GitState = ReturnType<typeof createGitState>;
