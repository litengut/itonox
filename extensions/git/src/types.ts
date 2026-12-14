/** Git sync's settings and results, shared by the renderer and the main process. */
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
/** What a sync did, for the status message. The renderer reloads the files afterwards. */
export type GitSyncResult = { message: string };

/** The methods the main process handles on `ext:git:<method>`. */
export type GitApi = {
  settings: () => Promise<GitSettings>;
  configure: (settings: GitSettings) => Promise<GitSettings>;
  sync: () => Promise<GitSyncResult>;
  status: () => Promise<GitStatus>;
  log: (options?: { noteId?: string; limit?: number }) => Promise<GitLogEntry[]>;
  test: (settings: GitRemote) => Promise<GitTestResult>;
  "auto-commit": () => Promise<number>;
};
