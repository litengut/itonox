import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import {
  assetsDirName,
  exists,
  filename,
  folderName,
  componentMetaFileName,
  componentOf,
  componentsDirName,
  interactiveFolder,
  isNoteFile,
  metaFileName,
  noteKey,
  parseJson,
  readOptional,
  reservedNoteFiles,
  propertiesFileName,
  type PropertyConfig,
  syncedFilePattern,
  tmpExclude,
  validateNote,
  writeAtomic,
  writeJson,
  type createLibrary,
} from "@itonox/library";
import type { Note } from "@itonox/notes";
import type {
  GitLogEntry,
  GitRemote,
  GitSettings,
  GitStatus,
  GitSyncResult,
  GitTestResult,
} from "../types";

const exec = promisify(execFile);

type Library = ReturnType<typeof createLibrary>;

/** Checks a remote and branch typed into Git sync settings. */
function validateSettings({
  remote,
  branch,
  autoCommit,
}: GitRemote & { autoCommit?: boolean }): GitSettings {
  const next = {
    remote: remote.trim(),
    branch: branch.trim(),
    autoCommit: autoCommit !== false,
  };
  if (
    next.remote &&
    !/^(?:https:\/\/[^\s]+|ssh:\/\/[^\s]+|[\w.-]+@[\w.-]+:[^\s]+|\/[^\r\n]+)$/.test(
      next.remote,
    )
  ) {
    throw new Error(
      "Enter an HTTPS or SSH Git URL, or an absolute local repository path.",
    );
  }
  if (/^https:\/\/[^/]*@/i.test(next.remote)) {
    throw new Error("Use Git's credential helper for HTTPS authentication.");
  }
  if (!/^[\w][\w./-]*$/.test(next.branch)) {
    throw new Error("Enter a Git branch name, such as main.");
  }
  return next;
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** Short, readable Git commit message for a set of changed note files. */
export function commitMessage(
  changes: { status: "A" | "M" | "D"; title: string | null }[],
) {
  const notes = changes.filter((change) => change.title !== null);
  if (!notes.length) return "Update Nox library settings";
  const verbs = { A: "Add", M: "Update", D: "Remove" } as const;
  const kinds = new Set(notes.map((change) => change.status));
  const verb = kinds.size === 1 ? verbs[notes[0].status] : "Update";
  const quoted = (title: string | null) =>
    `"${(title || "Untitled").replace(/\s+/g, " ").slice(0, 60)}"`;
  const subject =
    notes.length === 1
      ? `${verb} ${quoted(notes[0].title)}`
      : notes.length === 2
      ? `${verb} ${quoted(notes[0].title)} and ${quoted(notes[1].title)}`
      : `${verb} ${quoted(notes[0].title)} and ${notes.length - 1} more notes`;
  if (notes.length === 1) return subject;
  const marks = { A: "+", M: "~", D: "-" } as const;
  const body = notes
    .map((change) => `${marks[change.status]} ${quoted(change.title)}`)
    .join("\n");
  return `${subject}\n\n${body}`;
}

/**
 * Git sync of a notes library: automatic local commits, history, and sync
 * with a remote branch. Settings and sync state live in `userData`.
 */
export function createGitSync(userData: string, library: Library) {
  const {
    repository,
    directory,
    assetsDir,
    initialize,
    pruneAssets,
    referencedAssets,
  } = library;
  const { load } = library;
  const settings = path.join(userData, "git-sync.json");
  const syncStateFile = path.join(userData, "git-sync-state.json");

  const git = (...args: string[]) => gitIn(repository, ...args);

  async function gitIn(cwd: string, ...args: string[]) {
    try {
      const { stdout } = await exec(
        "git",
        ["-c", "core.hooksPath=/dev/null", ...args],
        {
          cwd,
          env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
          timeout: 90000,
          maxBuffer: 8 * 1024 * 1024,
        },
      );
      return stdout.trimEnd();
    } catch (cause) {
      const error = cause as NodeJS.ErrnoException & {
        killed?: boolean;
        stderr?: string;
        stdout?: string;
      };
      if (error.code === "ENOENT")
        throw new Error("Install Git to sync your library.");
      if (error.killed)
        throw new Error("Git timed out. Check your connection and try again.");
      throw new Error(
        (error.stderr || error.stdout || "Git operation failed.").trim(),
        { cause: error },
      );
    }
  }

  async function getSyncSettings(): Promise<GitSettings> {
    const saved = parseJson((await readOptional(settings)) ?? "");
    return {
      remote: typeof saved?.remote === "string" ? saved.remote : "",
      branch: typeof saved?.branch === "string" ? saved.branch : "main",
      // On unless turned off: local history costs nothing and needs no remote.
      autoCommit: saved?.autoCommit !== false,
    };
  }

  async function configure(input: GitSettings) {
    const next = validateSettings(input);
    await initialize();
    await git("check-ref-format", "--branch", next.branch);
    const previous = await getSyncSettings();
    await writeJson(settings, next);
    // Another remote or branch: earlier results no longer describe it.
    if (previous.remote !== next.remote || previous.branch !== next.branch) {
      await writeSyncState({ lastSyncedAt: null, lastError: null });
      await git("update-ref", "-d", syncedRef).catch(() => {});
    }
    return next;
  }

  type SyncState = { lastSyncedAt: number | null; lastError: string | null };
  async function readSyncState(): Promise<SyncState> {
    const saved = parseJson((await readOptional(syncStateFile)) ?? "");
    return {
      lastSyncedAt: Number.isFinite(saved?.lastSyncedAt)
        ? saved.lastSyncedAt
        : null,
      lastError: typeof saved?.lastError === "string" ? saved.lastError : null,
    };
  }
  async function writeSyncState(state: SyncState) {
    await fs.mkdir(userData, { recursive: true, mode: 0o700 });
    await writeAtomic(syncStateFile, JSON.stringify(state, null, 2) + "\n");
  }

  const syncedRef = "refs/itonox/synced";
  /** How many notes the repository paths belong to. */
  const noteCount = (files: string[]) =>
    new Set(files.map(noteKey).filter(Boolean)).size;

  let identity: string[] | undefined;
  /** Uses the user's Git identity when set, otherwise a local Nox one. */
  async function commitIdentity() {
    if (identity) return identity;
    try {
      await Promise.all([
        git("var", "GIT_AUTHOR_IDENT"),
        git("var", "GIT_COMMITTER_IDENT"),
      ]);
      identity = [];
    } catch {
      identity = ["-c", "user.name=Nox", "-c", "user.email=itonox@localhost"];
    }
    return identity;
  }

  /**
   * Commits every changed note file to the local library repository, with a
   * message naming the notes. Never touches the network. Returns how many
   * note files the commit changed (0 when there was nothing to commit).
   */
  async function commitChanges() {
    await initialize();
    await git("init", "-q", "--initial-branch=main");
    await pruneAssets();
    await git("add", "-A", "--", "notes", tmpExclude);
    const staged = (
      await git("diff", "--cached", "--no-renames", "--name-status", "-z")
    )
      .split("\0")
      .filter(Boolean);
    const changed: { status: "A" | "M" | "D"; file: string }[] = [];
    for (let i = 0; i + 1 < staged.length; i += 2) {
      const status = staged[i][0];
      changed.push({
        status: status === "A" || status === "D" ? status : "M",
        file: staged[i + 1],
      });
    }
    if (!changed.length) return 0;
    // One entry per note: an interactive note spans several files.
    const byNote = new Map<string, ("A" | "M" | "D")[]>();
    for (const { status, file } of changed) {
      const key = noteKey(file) ?? file;
      byNote.set(key, [...(byNote.get(key) ?? []), status]);
    }
    const titled = await Promise.all(
      [...byNote].map(async ([file, statuses]) => {
        const status = statuses.every((s) => s === statuses[0])
          ? statuses[0]
          : "M";
        return {
          status,
          title: await titleOf(file, status === "D" ? "HEAD" : undefined),
        };
      }),
    );
    await git(
      ...(await commitIdentity()),
      "commit",
      "-q",
      "-m",
      commitMessage(titled),
    );
    return noteCount(changed.map((change) => change.file));
  }

  /** Automatic commit after edits; does nothing when turned off. */
  async function autoCommit() {
    const { autoCommit } = await getSyncSettings();
    if (!autoCommit) {
      await pruneAssets();
      return 0;
    }
    return commitChanges();
  }

  /** Note files that differ from the last synced commit, without touching the index. */
  /** Note ids of repository paths that are note files. */
  const noteIds = (files: Iterable<string>) => [
    ...new Set(
      [...files].flatMap((file) => {
        if (isNoteFile(file))
          return [decodeURIComponent(path.basename(file, ".json"))];
        const folder = interactiveFolder(file);
        return folder ? [decodeURIComponent(folder)] : [];
      }),
    ),
  ];

  /** Ids of notes that differ from the last synced commit, without touching the index. */
  async function pendingChanges(): Promise<string[]> {
    await initialize();
    if (!(await exists(path.join(repository, ".git")))) {
      const entries = await fs.readdir(directory, { withFileTypes: true });
      return noteIds(
        entries.map((entry) =>
          entry.isDirectory()
            ? `notes/${entry.name}/${metaFileName}`
            : `notes/${entry.name}`,
        ),
      );
    }
    const synced = await git("rev-parse", "--verify", "-q", syncedRef).catch(
      () => "",
    );
    const exclude = tmpExclude;
    const untracked = (
      await git(
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
        "--",
        "notes",
        exclude,
      )
    )
      .split("\0")
      .filter(Boolean);
    if (!synced) {
      // Never synced: every note is waiting.
      const tracked = (await git("ls-files", "-z", "--", "notes", exclude))
        .split("\0")
        .filter(Boolean);
      return noteIds([...tracked, ...untracked]);
    }
    // Committed (automatically or not) and uncommitted edits since the last sync.
    const changed = (
      await git(
        "diff",
        "--no-renames",
        "--name-only",
        "-z",
        synced,
        "--",
        "notes",
        exclude,
      )
    )
      .split("\0")
      .filter(Boolean);
    return noteIds([...changed, ...untracked]);
  }

  /**
   * Recent commits of the library, or of one note when `noteId` is given,
   * newest first. `synced` tells whether the remote already has the commit.
   */
  async function history({
    noteId,
    limit = 30,
  }: { noteId?: string; limit?: number } = {}): Promise<GitLogEntry[]> {
    await initialize();
    if (!(await exists(path.join(repository, ".git")))) return [];
    const head = await git("rev-parse", "--verify", "-q", "HEAD").catch(
      () => "",
    );
    if (!head) return [];
    const synced = await git("rev-parse", "--verify", "-q", syncedRef).catch(
      () => "",
    );
    const unsynced = new Set(
      (synced
        ? await git("rev-list", "HEAD", `^${synced}`)
        : await git("rev-list", "HEAD")
      )
        .split("\n")
        .filter(Boolean),
    );
    const count = String(Math.max(1, Math.min(200, Math.floor(limit))));
    const args = [
      "log",
      "-n",
      count,
      "--format=%H%x1f%ct%x1f%an%x1f%s%x1e",
      "HEAD",
    ];
    if (noteId !== undefined) {
      args.push("--", `notes/${filename(noteId)}`);
      if (encodeURIComponent(noteId) !== assetsDirName)
        args.push(`notes/${folderName(noteId)}`);
    }
    return (await git(...args))
      .split("\x1e")
      .map((record) => record.trim())
      .filter(Boolean)
      .map((record) => {
        const [hash, time, author, subject] = record.split("\x1f");
        return {
          hash,
          at: Number(time) * 1000,
          author,
          subject,
          synced: !unsynced.has(hash),
        };
      });
  }

  async function syncStatus(): Promise<GitStatus> {
    const [settings, state] = await Promise.all([
      getSyncSettings(),
      readSyncState(),
    ]);
    let pendingIds: string[] = [];
    try {
      pendingIds = await pendingChanges();
    } catch {
      // Status is informational; a missing Git install shows up on sync.
    }
    return { ...settings, ...state, pending: pendingIds.length, pendingIds };
  }

  /** Reaches the remote without changing the library. */
  async function testRemote(settings: GitRemote): Promise<GitTestResult> {
    const { remote, branch } = validateSettings(settings);
    if (!remote) throw new Error("Enter a remote repository to test.");
    await fs.mkdir(userData, { recursive: true, mode: 0o700 });
    await gitIn(userData, "check-ref-format", "--branch", branch);
    const ref = `refs/heads/${branch}`;
    const heads = await gitIn(
      userData,
      "ls-remote",
      "--heads",
      "--",
      remote,
      ref,
    );
    const branchExists = heads
      .split("\n")
      .some((line) => line.split("\t")[1] === ref);
    return {
      branchExists,
      message: branchExists
        ? `Connected. Branch ${branch} is ready to sync.`
        : `Connected. The first sync creates branch ${branch}.`,
    };
  }

  /** Title of a note file in the working tree, or at `revision` when given. */
  async function titleOf(file: string, revision?: string) {
    const component = componentOf(file);
    if (component) return `${component} component`;
    if (!isNoteFile(file) && !interactiveFolder(file)) return null;
    const text = revision
      ? await git("show", `${revision}:${file}`).catch(() => null)
      : await readOptional(path.join(repository, file));
    const note = text === null ? null : parseJson(text);
    return typeof note?.title === "string" ? note.title : "";
  }

  /**
   * Settles a merge where both copies changed the same files. For a note, the
   * most recently edited version keeps its place and the other is saved as a
   * separate "conflict copy" note, so no edits are lost. Spaces and tag
   * settings keep the local version. Returns the titles of the copies.
   */
  async function resolveConflicts(files: string[]) {
    const copies: string[] = [];
    for (const file of files) {
      const stage = (n: 2 | 3) =>
        git("show", `:${n}:${file}`).then(
          (text) => text + "\n",
          () => null,
        );
      const [ours, theirs] = await Promise.all([stage(2), stage(3)]);
      const target = path.join(repository, file);
      const name = path.basename(file);
      // Assets are named by content, so either side's copy is the same file.
      if (file.startsWith(`notes/${assetsDirName}/`)) {
        if (ours === null && theirs === null)
          await git("rm", "--cached", "-q", "--", file);
        else {
          await git(
            "checkout",
            ours === null ? "--theirs" : "--ours",
            "--",
            file,
          );
          await git("add", "--", file);
        }
        continue;
      }
      const keep = async (text: string) => {
        await writeAtomic(target, text);
        await git("add", "--", file);
      };
      // A component file: the copy whose component.json was edited last wins.
      const component = componentOf(file);
      if (component) {
        const updated = async (revision: string) => {
          const text = await git(
            "show",
            `${revision}:notes/${componentsDirName}/${component}/${componentMetaFileName}`,
          ).catch(() => "");
          const value = parseJson(text)?.updated;
          return Number.isFinite(value) ? (value as number) : 0;
        };
        const [local, remote] = await Promise.all([
          updated("HEAD"),
          updated("FETCH_HEAD"),
        ]);
        const kept = remote > local ? theirs ?? ours : ours ?? theirs;
        if (kept === null) await git("rm", "--cached", "-q", "--", file);
        else {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await keep(kept);
        }
        continue;
      }
      // A file of an interactive note: the copy whose node.json was edited
      // last wins, file by file. No conflict copy is made.
      const folder = interactiveFolder(file);
      if (folder) {
        const updated = async (revision: string) => {
          const text = await git(
            "show",
            `${revision}:notes/${folder}/${metaFileName}`,
          ).catch(() => "");
          const value = parseJson(text)?.updated;
          return Number.isFinite(value) ? (value as number) : 0;
        };
        const [local, remote] = await Promise.all([
          updated("HEAD"),
          updated("FETCH_HEAD"),
        ]);
        const kept = remote > local ? theirs ?? ours : ours ?? theirs;
        if (kept === null) await git("rm", "--cached", "-q", "--", file);
        else {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await keep(kept);
        }
        continue;
      }
      // Edited on one side and deleted on the other: keep the edits.
      if (ours === null || theirs === null) {
        const kept = ours ?? theirs;
        if (kept === null) await git("rm", "--cached", "-q", "--", file);
        else await keep(kept);
        continue;
      }
      if (name === propertiesFileName) {
        const local: PropertyConfig = JSON.parse(ours);
        const remote: PropertyConfig = JSON.parse(theirs);
        if (
          !local.definitions ||
          !remote.definitions ||
          local.version !== 2 ||
          remote.version !== 2
        )
          throw new Error("Cannot merge incompatible property definitions.");
        // Keep local settings on a conflict, but retain IDs used by remote notes.
        const merged = new Map(local.definitions.map((def) => [def.id, def]));
        for (const def of remote.definitions) {
          const current = merged.get(def.id);
          if (!current) merged.set(def.id, def);
          else if (
            current.type !== def.type ||
            current.itemType !== def.itemType
          )
            throw new Error(
              `Conflicting types for property “${def.name}”. Resolve the type before syncing.`,
            );
          else if (def.options) {
            const ids = new Set(current.options?.map((option) => option.id));
            const extra = def.options.filter((option) => !ids.has(option.id));
            if (extra.length)
              current.options = [...(current.options ?? []), ...extra];
          }
        }
        await keep(
          JSON.stringify(
            { ...local, definitions: [...merged.values()] },
            null,
            2,
          ) + "\n",
        );
        continue;
      }
      if (reservedNoteFiles.has(name)) {
        await keep(ours);
        continue;
      }
      const local = validateNote(parseJson(ours), name);
      const remote = validateNote(parseJson(theirs), name);
      if (!local || !remote) {
        throw new Error(
          `Git sync stopped because ${file} changed in both copies and could not be read.`,
        );
      }
      const remoteWins = remote.updated > local.updated;
      const loser = remoteWins ? local : remote;
      await keep(remoteWins ? theirs : ours);
      const { oneNote: _link, ...rest } = loser;
      const copy: Note = {
        ...rest,
        id: randomUUID(),
        title: `${loser.title || "Untitled"} (conflict copy)`,
        conversation: loser.conversation && {
          messages: loser.conversation.messages,
        },
      };
      const copyFile = `notes/${filename(copy.id)}`;
      await writeAtomic(
        path.join(repository, copyFile),
        JSON.stringify(copy, null, 2) + "\n",
      );
      await git("add", "--", copyFile);
      copies.push(copy.title);
    }
    return copies;
  }

  /**
   * After a merge, brings back assets a merged note refers to but one side
   * deleted as unused (for example the same image added again on the other
   * copy), taking them from either side or their common ancestor.
   */
  async function restoreAssets() {
    const { names } = await referencedAssets();
    const base = await git("merge-base", "HEAD", "FETCH_HEAD").catch(() => "");
    for (const name of names) {
      const target = path.join(assetsDir, name);
      if (await exists(target)) continue;
      for (const revision of ["HEAD", "FETCH_HEAD", base].filter(Boolean)) {
        const file = `notes/${assetsDirName}/${name}`;
        const blob = await exec(
          "git",
          [
            "-c",
            "core.hooksPath=/dev/null",
            "cat-file",
            "blob",
            `${revision}:${file}`,
          ],
          { cwd: repository, encoding: "buffer", maxBuffer: 256 * 1024 * 1024 },
        ).catch(() => null);
        if (!blob) continue;
        await fs.mkdir(assetsDir, { recursive: true, mode: 0o700 });
        await fs.writeFile(target, blob.stdout, { mode: 0o600 });
        await git("add", "--", file);
        break;
      }
    }
  }

  async function sync(): Promise<GitSyncResult> {
    try {
      const result = await syncOnce();
      await git("update-ref", syncedRef, "HEAD").catch(() => {});
      await writeSyncState({ lastSyncedAt: Date.now(), lastError: null });
      return result;
    } catch (error) {
      const previous = await readSyncState().catch(() => null);
      await writeSyncState({
        lastSyncedAt: previous?.lastSyncedAt ?? null,
        lastError: (error as Error).message || String(error),
      }).catch(() => {});
      throw error;
    }
  }

  async function syncOnce() {
    const { remote, branch } = await getSyncSettings();
    if (!remote)
      throw new Error("Set a Git remote in Git sync settings first.");
    await initialize();
    await git("init", "--initial-branch=main");
    const ref = `refs/heads/${branch}`;
    let exists = true;
    try {
      await git("fetch", "--no-tags", "--", remote, ref);
    } catch (error) {
      // A new remote may not have the branch yet. Preserve other fetch errors.
      const branches = await git("ls-remote", "--heads", "--", remote, ref);
      const branchExists = branches
        .split("\n")
        .some((line) => line.split("\t")[1] === ref);
      if (branchExists) {
        throw error;
      }
      exists = false;
    }

    if (exists) {
      const entries = await git("ls-tree", "-r", "-z", "FETCH_HEAD");
      for (const entry of entries.split("\0").filter(Boolean)) {
        const [header, file] = entry.split("\t");
        if (
          !header.startsWith("100644 blob ") ||
          !syncedFilePattern.test(file)
        ) {
          throw new Error(
            "Use a dedicated Git branch containing only Nox note files.",
          );
        }
      }
    }

    await commitChanges();
    const head = await git("rev-parse", "--verify", "-q", "HEAD").catch(
      () => "",
    );
    // Notes this copy has that the remote lacks, including earlier automatic commits.
    let sent = 0;
    if (head) {
      const base = exists
        ? await git("merge-base", "FETCH_HEAD", "HEAD").catch(() => "")
        : "";
      sent = noteCount(
        (base
          ? await git(
              "diff",
              "--no-renames",
              "--name-only",
              base,
              "HEAD",
              "--",
              "notes",
            )
          : await git("ls-tree", "-r", "--name-only", "HEAD")
        )
          .split("\n")
          .filter(Boolean),
      );
    }
    let received = 0;
    let copies: string[] = [];
    const summary = () => {
      const parts = [
        sent && `${plural(sent, "note")} sent`,
        received && `${plural(received, "note")} received`,
        copies.length &&
          `${plural(copies.length, "conflicting note")} kept as ${
            copies.length === 1 ? "a copy" : "copies"
          }`,
      ].filter(Boolean);
      return parts.length
        ? `Synced with ${branch}: ${parts.join(", ")}.`
        : `Already up to date with ${branch}.`;
    };
    if (exists) {
      const commits = (
        await git("rev-parse", "--revs-only", "HEAD", "FETCH_HEAD")
      ).split("\n");
      const fetched = commits[commits.length - 1];
      if (commits.length === 2 && commits[0] === fetched) {
        return { message: summary() };
      }
      const before = commits.length === 2 ? commits[0] : null;
      const countReceived = async () => {
        const files = before
          ? await git(
              "diff",
              "--no-renames",
              "--name-only",
              before,
              "HEAD",
              "--",
              "notes",
            )
          : await git("ls-tree", "-r", "--name-only", "HEAD");
        // Conflict copies are new here but hold local edits, not remote ones.
        const count = noteCount(files.split("\n").filter(Boolean));
        return Math.max(0, count - copies.length);
      };
      const mergeIdentity = await commitIdentity();

      try {
        await git(
          ...mergeIdentity,
          "merge",
          "--allow-unrelated-histories",
          "--no-edit",
          "--no-commit",
          "FETCH_HEAD",
        );
      } catch (error) {
        const conflicts = await git("diff", "--name-only", "--diff-filter=U");
        if (!conflicts) throw error;
        try {
          copies = await resolveConflicts(conflicts.split("\n"));
        } catch (resolveError) {
          await git("merge", "--abort");
          throw resolveError;
        }
      }
      if (await readOptional(path.join(repository, ".git", "MERGE_HEAD"))) {
        try {
          await restoreAssets();
          // Every note must still read before the merge is committed.
          await load();
        } catch (error) {
          await git("merge", "--abort");
          throw error;
        }
        await git(...mergeIdentity, "commit", "--no-edit");
      } else if ((await git("rev-parse", "--verify", "HEAD")) === fetched) {
        // Fast-forward: everything came from the remote.
        received = await countReceived();
        return { message: summary() };
      }
      received = await countReceived();
    } else if (!head) {
      return { message: "There are no notes to sync yet." };
    }
    await git("push", "--", remote, `HEAD:${ref}`);
    return { message: summary() };
  }

  return {
    getSyncSettings,
    configure,
    sync,
    autoCommit,
    history,
    syncStatus,
    testRemote,
  };
}

export type GitSync = ReturnType<typeof createGitSync>;
