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
  /** Signed-in GitHub account, or null. */
  account: string | null;
};
export type GitHubRepo = { fullName: string; private: boolean };
/** An existing repository ("owner/name") or a new private one to create. */
export type GitHubRepoChoice = { repo: string } | { create: string };
/** The code to enter at GitHub's device sign-in page. */
export type GitHubSignIn = { userCode: string; url: string };
export type GitLogEntry = {
  hash: string;
  /** Commit time, ms since epoch. */
  at: number;
  author: string;
  subject: string;
  /** Whether the remote already has this commit. */
  synced: boolean;
};
/** What a sync did, for the status message. The renderer reloads the files afterwards. */
export type GitSyncResult = { message: string };

/** The methods the main process handles on `ext:git:<method>`. */
export type GitApi = {
  "sign-in": () => Promise<GitHubSignIn>;
  /** Waits for browser approval; resolves to the GitHub login. */
  "finish-sign-in": () => Promise<string>;
  repos: () => Promise<GitHubRepo[]>;
  /** Syncs to a GitHub repository, creating it when asked. */
  connect: (choice: GitHubRepoChoice) => Promise<void>;
  /** Syncs to any Git remote, using the system's Git credentials. */
  "use-remote": (remote: string) => Promise<void>;
  /** Stops syncing to a remote; local commits continue. */
  disconnect: () => Promise<void>;
  "cancel-sign-in": () => Promise<void>;
  "sign-out": () => Promise<void>;
  sync: () => Promise<GitSyncResult>;
  status: () => Promise<GitStatus>;
  log: (options?: { noteId?: string; limit?: number }) => Promise<GitLogEntry[]>;
  "auto-commit": () => Promise<number>;
};
