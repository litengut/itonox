import type { Accessor } from "solid-js";
import { nox } from "@nox/core/bridge";
import type { Note } from "@nox/core/notes";
import type { SpacesState } from "@nox/core/spaces";
import { noteCountLabel } from "@nox/properties/optionUsage";
import { readableError } from "@nox/ui/errors";
import type { SaveStatus, createSaveQueue } from "./saveQueue";

/** What the library operations need from the app: a small, explicit surface instead of the store. */
export type LibraryOperationsHost = {
  ready: Accessor<boolean>;
  setReady: (ready: boolean) => void;
  setSyncing: (syncing: boolean) => void;
  setMessage: (message: string) => void;
  setSaveStatus: (status: SaveStatus) => void;
  /** Whether Claude, the index or an import is running. */
  busy: () => boolean;
  /** Writes a pending canvas edit into its note. */
  flushCanvas: () => void;
  /** Shows no note. */
  closeNote: () => void;
  /** Writes the spaces now if a write is scheduled. */
  flushSpaces: () => void;
  /** The pending write of the spaces. */
  spacesSaved: () => Promise<void>;
  /** The pending write of the property config. */
  propertiesSaved: () => Promise<void>;
  /** Writes the property config again after a failed save. */
  rewriteProperties: () => Promise<void>;
  saveQueue: Pick<ReturnType<typeof createSaveQueue>, "flush" | "settled" | "reset">;
  /** Takes the spaces read from disk. */
  replaceSpaces: (state: SpacesState) => void;
  /** Migrates the raw notes read from disk with the property config's text. */
  loadNotes: (properties: string | null, notes: Note[]) => Promise<Note[]>;
  setNotes: (notes: Note[]) => void;
  /** Tells the extensions the library was read again. */
  emitLoaded: () => void;
};

/**
 * What changes the whole library: running a task with editing paused, reading
 * it from disk again, moving it to another folder and migrating its note files.
 */
export function createLibraryOperations(host: LibraryOperationsHost) {
  // Plain mirror: handlers read it right after writing.
  let syncLock = false;

  /** Writes every pending note, space and tag save; throws if a note save still fails. */
  async function writePendingSaves() {
    // The save queue writes notes in order and keeps failed ones to retry.
    host.flushSpaces();
    await Promise.all([host.spacesSaved(), host.propertiesSaved()]);
    await host.rewriteProperties();
    await host.saveQueue.flush();
  }

  /**
   * Runs `task` (a sync, say) with editing paused: closes the open note, writes
   * pending saves, and locks the library until it finishes. Resolves to
   * undefined without running it while another operation is in progress.
   */
  async function withLibraryLock<T>(
    task: () => Promise<T>,
  ): Promise<T | undefined> {
    if (!host.ready() || syncLock) return undefined;
    if (host.busy()) {
      host.setMessage("Wait for the current operation to finish first.");
      return undefined;
    }
    host.flushCanvas();
    syncLock = true;
    host.setSyncing(true);
    host.closeNote();
    host.setMessage("");
    try {
      await writePendingSaves();
      return await task();
    } finally {
      syncLock = false;
      host.setSyncing(false);
    }
  }

  /** Reads notes, spaces and tags from disk again, after something rewrote the files. */
  async function reloadLibrary() {
    try {
      const [reloadedNotes, reloadedSpaces, reloadedProperties] =
        await Promise.all([
          nox.load(),
          nox.loadSpaces(),
          nox.loadPropertyConfig(),
        ]);
      if (reloadedSpaces !== null && reloadedSpaces.spaces.length > 0) {
        host.replaceSpaces(reloadedSpaces);
      }
      host.setNotes(await host.loadNotes(reloadedProperties, reloadedNotes));
      host.saveQueue.reset();
      host.setSaveStatus("Saved locally");
      host.emitLoaded();
    } catch (error) {
      host.setReady(false);
      host.setMessage(`Notes could not be reloaded. ${readableError(error)}`);
      throw error;
    }
  }

  /** Waits for pending note saves; false when the last one failed. */
  async function savesSettled() {
    return host.saveQueue.settled();
  }

  /** Saves pending edits, then moves the library to a folder the user picks. */
  async function changeLibraryFolder() {
    if (!host.ready() || syncLock) return null;
    if (host.busy()) {
      host.setMessage(
        "Wait for the current operation to finish before moving notes.",
      );
      return null;
    }
    host.flushCanvas();
    syncLock = true;
    try {
      await writePendingSaves();
      const change = await nox.chooseLibraryFolder();
      if (change.canceled) return null;
      if (change.result === "opened") {
        // A different library: start over from its files.
        location.reload();
      } else if (change.result === "moved") {
        host.setMessage(`Notes moved to ${change.path}.`);
      }
      return change.path;
    } catch (error) {
      throw new Error(readableError(error));
    } finally {
      syncLock = false;
    }
  }

  /** Migrates every note file in the library to the latest format on disk. */
  async function migrateNotes() {
    try {
      const result = await withLibraryLock(async () => {
        const summary = await nox.migrateNotes();
        if (summary.migrated > 0) await reloadLibrary();
        return summary;
      });
      if (!result) return;
      if (result.failed > 0) {
        host.setMessage(
          `Migrated ${noteCountLabel(result.migrated)}; ${noteCountLabel(result.failed)} could not be rewritten.`,
        );
      } else if (result.migrated > 0) {
        host.setMessage(
          `Migrated ${noteCountLabel(result.migrated)} to the latest format.`,
        );
      } else {
        host.setMessage(
          `All ${noteCountLabel(result.total)} are already in the latest format.`,
        );
      }
    } catch (error) {
      host.setMessage(`Could not migrate notes. ${readableError(error)}`);
    }
  }

  return {
    /** Whether a library operation or sync has editing paused. */
    locked: () => syncLock,
    withLibraryLock,
    reloadLibrary,
    savesSettled,
    changeLibraryFolder,
    migrateNotes,
  };
}

export type LibraryOperations = ReturnType<typeof createLibraryOperations>;
