import type { Note } from "@itonox/notes";

export type GitRemote = { remote: string; branch: string };
export type GitSettings = GitRemote & {
  /** Commit note changes locally as you edit; Sync then only pushes. */
  autoCommit: boolean;
};
/** Where Git sync stands, for the settings page and the sync button. */
export type GitStatus = GitSettings & {
  /** When the last sync finished without error (ms since epoch). */
  lastSyncedAt: number | null;
  /** Error from the most recent sync attempt; null when it succeeded. */
  lastError: string | null;
  /** Notes changed locally since the last sync commit. */
  pending: number;
  /** Ids of those notes. */
  pendingIds: string[];
};
export type GitLogEntry = {
  hash: string;
  /** Commit time, ms since epoch. */
  at: number;
  author: string;
  subject: string;
  /** Whether the remote already has this commit. */
  synced: boolean;
};
export type GitTestResult = { branchExists: boolean; message: string };
export type NoteChanges = { upserts: Note[]; removed: string[] };
export type Preferences = Record<string, unknown>;
/** A component as stored: its source and the raw text of `component.json`. */
export type StoredComponent = { name: string; source: string; json: string };
