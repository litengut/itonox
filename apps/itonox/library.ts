import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GitSettings, NoteChanges } from "./bridge";
import { noteDateKey, type Note } from "./src/notes";

const exec = promisify(execFile);
const filename = (id: string) => encodeURIComponent(id) + ".json";

async function readOptional(file: string) {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeAtomic(file: string, text: string) {
  await fs.writeFile(file + ".tmp", text, { mode: 0o600 });
  await fs.rename(file + ".tmp", file);
}

function parseJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function validateNote(
  note: ReturnType<typeof parseJson>,
  name?: string,
): Note | null {
  if (
    !note ||
    typeof note.id !== "string" ||
    !note.id ||
    !["canvas", "markdown"].includes(note.kind) ||
    typeof note.title !== "string" ||
    typeof note.markdown !== "string" ||
    !Array.isArray(note.elements) ||
    !note.files ||
    !Number.isFinite(note.updated)
  ) {
    return null;
  }
  try {
    const expectedName = filename(note.id);
    if (name !== undefined && expectedName !== name) return null;
  } catch {
    return null;
  }
  if (
    typeof note.creationDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(note.creationDate)
  ) {
    note.creationDate = noteDateKey(note.updated);
  }
  return note;
}

export function createLibrary(userData: string) {
  const repository = path.join(userData, "library");
  const directory = path.join(repository, "notes");
  const migration = path.join(userData, "library-migrated");
  const settings = path.join(userData, "git-sync.json");

  async function initialize() {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    if (!(await fs.lstat(directory)).isDirectory()) {
      throw new Error("The notes directory must be a regular directory.");
    }
    if (await readOptional(migration)) return;
    const legacy = await readOptional(path.join(userData, "notes.json"));
    const legacyNotes = legacy === null ? null : parseJson(legacy);
    for (const value of Array.isArray(legacyNotes) ? legacyNotes : []) {
      const note = validateNote(value);
      if (!note) continue;
      const file = path.join(directory, filename(note.id));
      if ((await readOptional(file)) === null) {
        await writeAtomic(file, JSON.stringify(note, null, 2) + "\n");
      }
    }
    await writeAtomic(migration, "1\n");
  }

  async function load() {
    await initialize();
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const notes = [];
    for (const entry of entries) {
      if (!entry.name.endsWith(".json") || !entry.isFile()) continue;
      const contents = await readOptional(path.join(directory, entry.name));
      if (contents === null) continue;
      const note = validateNote(parseJson(contents), entry.name);
      if (note) notes.push(note);
    }
    return notes;
  }

  async function save(notes: Note[]) {
    const current = await load();
    const byId = new Map(current.map((note) => [note.id, note]));
    for (const note of notes) {
      const json = JSON.stringify(note);
      if (JSON.stringify(byId.get(note.id)) !== json) {
        await writeAtomic(
          path.join(directory, filename(note.id)),
          JSON.stringify(note, null, 2) + "\n",
        );
      }
      byId.delete(note.id);
    }
    for (const id of byId.keys())
      await fs.unlink(path.join(directory, filename(id)));
  }

  async function saveChanges({ upserts, removed }: NoteChanges) {
    await initialize();
    for (const note of upserts) {
      await writeAtomic(
        path.join(directory, filename(note.id)),
        JSON.stringify(note, null, 2) + "\n",
      );
    }
    for (const id of removed) {
      await fs.rm(path.join(directory, filename(id)), { force: true });
    }
  }

  async function git(...args: string[]) {
    try {
      const { stdout } = await exec(
        "git",
        ["-c", "core.hooksPath=/dev/null", ...args],
        {
          cwd: repository,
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
    const saved = await readOptional(settings);
    return saved ? JSON.parse(saved) : { remote: "", branch: "main" };
  }

  async function configure({ remote, branch }: GitSettings) {
    const next = { remote: remote.trim(), branch: branch.trim() };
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
    await initialize();
    await git("check-ref-format", "--branch", next.branch);
    await writeAtomic(settings, JSON.stringify(next, null, 2) + "\n");
    return next;
  }

  async function sync() {
    const { remote, branch } = await getSyncSettings();
    if (!remote)
      throw new Error("Set a Git remote in Git sync settings first.");
    await initialize();
    await git("init", "--initial-branch=main");
    const ref = `refs/heads/${branch}`;
    const remoteBranches = await git("ls-remote", "--heads", "--", remote);
    const exists = remoteBranches
      .split("\n")
      .some((line) => line.split("\t")[1] === ref);

    if (exists) {
      await git("fetch", "--no-tags", "--", remote, ref);
      const entries = await git("ls-tree", "-r", "-z", "FETCH_HEAD");
      for (const entry of entries.split("\0").filter(Boolean)) {
        const [header, file] = entry.split("\t");
        if (
          !header.startsWith("100644 blob ") ||
          !/^notes\/[\w.!'()%~-]+\.json$/.test(file)
        ) {
          throw new Error(
            "Use a dedicated Git branch containing only Itonox note files.",
          );
        }
      }
    }

    await git("add", "-A", "--", "notes", ":(glob,exclude)notes/*.tmp");
    const changed = await git("diff", "--cached", "--name-only");
    const identity = [];
    try {
      await git("var", "GIT_AUTHOR_IDENT");
      await git("var", "GIT_COMMITTER_IDENT");
    } catch {
      identity.push(
        "-c",
        "user.name=Itonox",
        "-c",
        "user.email=itonox@localhost",
      );
    }
    if (changed) await git(...identity, "commit", "-m", "Save Itonox notes");
    if (exists) {
      try {
        await git(
          ...identity,
          "merge",
          "--allow-unrelated-histories",
          "--no-edit",
          "--no-commit",
          "FETCH_HEAD",
        );
      } catch (error) {
        const conflicts = await git("diff", "--name-only", "--diff-filter=U");
        if (!conflicts) throw error;
        await git("merge", "--abort");
        throw new Error(
          `Git sync stopped because both copies changed the same note: ${conflicts
            .split("\n")
            .join(", ")}`,
        );
      }
      if (await readOptional(path.join(repository, ".git", "MERGE_HEAD"))) {
        try {
          await load();
        } catch (error) {
          await git("merge", "--abort");
          throw error;
        }
        await git(...identity, "commit", "--no-edit");
      }
    } else if (!changed) {
      let hasCommit = true;
      try {
        await git("rev-parse", "--verify", "HEAD");
      } catch {
        hasCommit = false;
      }
      if (!hasCommit)
        return { notes: [], message: "There are no notes to sync yet." };
    }
    await git("push", "--", remote, `HEAD:${ref}`);
    return { notes: await load(), message: `Notes synced to ${branch}.` };
  }

  return { load, save, saveChanges, getSyncSettings, configure, sync };
}
