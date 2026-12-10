import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  GitSettings,
  NoteChanges,
  Preferences,
  TagsConfig,
} from "./bridge";
import type { SpacesState } from "./src/app/spaces";
import {
  interactivePermissions,
  noteDateKey,
  type InteractiveMeta,
  type Note,
} from "./src/notes";

const exec = promisify(execFile);
const filename = (id: string) => encodeURIComponent(assertNoteId(id)) + ".json";
/** Interactive notes are folders named by their encoded ID. */
const folderName = (id: string) => encodeURIComponent(assertNoteId(id));
const sourceFileName = "index.jsx";
const metaFileName = "node.json";
const stateFileName = "state.json";
const assetsDirName = "assets";
/** Asset file names: one level, no hidden files, no path separators. */
const assetNamePattern = /^[\w][\w .()-]{0,119}$/;

export function assertNoteId(id: string) {
  if (!id || id.length > 200 || id.includes("\0")) {
    throw new Error("Invalid note ID.");
  }
  const encoded = encodeURIComponent(id);
  if (encoded === "." || encoded === ".." || encoded.startsWith(".")) {
    throw new Error("Invalid note ID.");
  }
  return id;
}

export function assertAssetName(name: string) {
  if (!assetNamePattern.test(name) || name.includes("..") || name.endsWith(".tmp"))
    throw new Error(
      "Use a plain asset file name, like chart.png (letters, digits, spaces, . _ - ( )).",
    );
  return name;
}
const spacesFileName = "spaces.json";
const tagsFileName = "tags.json";
const reservedNoteFiles = new Set([spacesFileName, tagsFileName]);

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
    !["canvas", "markdown", "interactive"].includes(note.kind) ||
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

function parseMeta(value: unknown): InteractiveMeta {
  const meta = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  const rawPermissions = Array.isArray(meta.permissions) ? meta.permissions : [];
  const permissions = interactivePermissions.filter((item) =>
    rawPermissions.includes(item),
  );
  return {
    ...(typeof meta.description === "string" && {
      description: meta.description,
    }),
    ...(permissions.length && { permissions }),
  };
}

/** `node.json`: the note's fields, without what lives in other files. */
function interactiveFiles(note: Note) {
  const {
    interactive,
    markdown: _markdown,
    elements: _elements,
    files: _files,
    ...fields
  } = note;
  return {
    meta: JSON.stringify({ ...fields, meta: interactive?.meta ?? {} }, null, 2) + "\n",
    source: interactive?.source ?? "",
    state:
      interactive?.state && Object.keys(interactive.state).length
        ? JSON.stringify(interactive.state, null, 2) + "\n"
        : null,
  };
}

/**
 * Files a synced branch may contain: note JSON files, and interactive note
 * folders with their source, settings, saved state, and assets.
 */
export const syncedFilePattern =
  /^notes\/(?!\.\.?(?:\/|$))(?:[\w.!'()%~-]+\.json|[\w.!'()%~-]+\/(?:index\.jsx|node\.json|state\.json|assets\/[\w][\w .()-]*))$/;

export function createLibrary(userData: string) {
  const repository = path.join(userData, "library");
  const directory = path.join(repository, "notes");
  const spacesFile = path.join(directory, spacesFileName);
  const tagsFile = path.join(directory, tagsFileName);
  const preferencesFile = path.join(userData, "preferences.json");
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
    const files = entries.filter(
      (entry) =>
        (entry.name.endsWith(".json") &&
          !reservedNoteFiles.has(entry.name) &&
          entry.isFile()) ||
        (entry.isDirectory() && !entry.name.startsWith(".")),
    );
    const notes: (Note | null)[] = new Array(files.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(16, files.length) }, async () => {
        while (next < files.length) {
          const index = next++;
          const entry = files[index];
          if (entry.isDirectory()) {
            notes[index] = await loadInteractive(entry.name);
            continue;
          }
          const contents = await readOptional(path.join(directory, entry.name));
          notes[index] =
            contents === null
              ? null
              : validateNote(parseJson(contents), entry.name);
        }
      }),
    );
    return notes.filter((note): note is Note => note !== null);
  }

  /** Reads an interactive note's folder; null when it is not one. */
  async function loadInteractive(name: string): Promise<Note | null> {
    const folder = path.join(directory, name);
    const [metaText, source, stateText, assets] = await Promise.all([
      readOptional(path.join(folder, metaFileName)),
      readOptional(path.join(folder, sourceFileName)),
      readOptional(path.join(folder, stateFileName)),
      listAssetsIn(folder),
    ]);
    if (metaText === null) return null;
    const fields = parseJson(metaText);
    if (!fields || typeof fields !== "object") return null;
    const state = stateText === null ? null : parseJson(stateText);
    const note = validateNote({
      ...fields,
      kind: "interactive",
      markdown: "",
      elements: [],
      files: {},
    });
    if (!note || folderName(note.id) !== name) return null;
    delete (note as { meta?: unknown }).meta;
    note.interactive = {
      source: source ?? "",
      meta: parseMeta(fields.meta),
      ...(assets.length && { assets }),
      ...(state && typeof state === "object" && !Array.isArray(state) && { state }),
    };
    return note;
  }

  async function listAssetsIn(folder: string) {
    try {
      const entries = await fs.readdir(path.join(folder, assetsDirName), {
        withFileTypes: true,
      });
      return entries
        .filter(
          (entry) =>
            entry.isFile() &&
            assetNamePattern.test(entry.name) &&
            !entry.name.endsWith(".tmp"),
        )
        .map((entry) => entry.name)
        .sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async function writeNote(note: Note) {
    if (note.kind !== "interactive") {
      await writeAtomic(
        path.join(directory, filename(note.id)),
        JSON.stringify(note, null, 2) + "\n",
      );
      return;
    }
    const folder = path.join(directory, folderName(note.id));
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    const files = interactiveFiles(note);
    await writeAtomic(path.join(folder, sourceFileName), files.source);
    if (files.state === null)
      await fs.rm(path.join(folder, stateFileName), { force: true });
    else await writeAtomic(path.join(folder, stateFileName), files.state);
    // node.json last: a folder counts as a note once it exists.
    await writeAtomic(path.join(folder, metaFileName), files.meta);
  }

  async function removeNote(id: string) {
    await fs.rm(path.join(directory, filename(id)), { force: true });
    await fs.rm(path.join(directory, folderName(id)), {
      recursive: true,
      force: true,
    });
  }

  /** Absolute path of an interactive note's asset (it may not exist). */
  function assetPath(id: string, name: string) {
    const resolved = path.resolve(
      directory,
      folderName(id),
      assetsDirName,
      assertAssetName(name),
    );
    const root = path.resolve(directory) + path.sep;
    if (!resolved.startsWith(root)) throw new Error("Invalid asset path.");
    return resolved;
  }

  async function writeAsset(id: string, name: string, data: Uint8Array) {
    await initialize();
    const file = assetPath(id, name);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file + ".tmp", data, { mode: 0o600 });
    await fs.rename(file + ".tmp", file);
    return listAssetsIn(path.join(directory, folderName(id)));
  }

  async function removeAsset(id: string, name: string) {
    await fs.rm(assetPath(id, name), { force: true });
    return listAssetsIn(path.join(directory, folderName(id)));
  }

  async function save(notes: Note[]) {
    const current = await load();
    const byId = new Map(current.map((note) => [note.id, note]));
    for (const note of notes) {
      const json = JSON.stringify(note);
      if (JSON.stringify(byId.get(note.id)) !== json) await writeNote(note);
      byId.delete(note.id);
    }
    for (const id of byId.keys()) await removeNote(id);
  }

  async function saveChanges({ upserts, removed }: NoteChanges) {
    await initialize();
    for (const note of upserts) await writeNote(note);
    for (const id of removed) await removeNote(id);
  }

  async function loadSpaces() {
    await initialize();
    return readOptional(spacesFile);
  }

  async function saveSpaces(spaces: SpacesState) {
    await initialize();
    await writeAtomic(spacesFile, JSON.stringify(spaces, null, 2) + "\n");
  }

  async function loadTags() {
    await initialize();
    return readOptional(tagsFile);
  }

  async function saveTags(tags: TagsConfig) {
    await initialize();
    await writeAtomic(tagsFile, JSON.stringify(tags, null, 2) + "\n");
  }

  function loadPreferencesSync(): Preferences | null {
    try {
      const parsed: unknown = JSON.parse(readFileSync(preferencesFile, "utf8"));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Preferences)
        : null;
    } catch {
      return null;
    }
  }

  async function savePreferences(prefs: Preferences) {
    await fs.mkdir(userData, { recursive: true, mode: 0o700 });
    await writeAtomic(preferencesFile, JSON.stringify(prefs, null, 2) + "\n");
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
            "Use a dedicated Git branch containing only Itonox note files.",
          );
        }
      }
    }

    await git("add", "-A", "--", "notes", ":(glob,exclude)notes/**/*.tmp");
    const changed = await git("diff", "--cached", "--name-only");
    let identity: string[] | undefined;
    async function commitIdentity() {
      if (identity) return identity;
      try {
        await Promise.all([
          git("var", "GIT_AUTHOR_IDENT"),
          git("var", "GIT_COMMITTER_IDENT"),
        ]);
        identity = [];
      } catch {
        identity = [
          "-c",
          "user.name=Itonox",
          "-c",
          "user.email=itonox@localhost",
        ];
      }
      return identity;
    }

    if (changed) {
      await git(...(await commitIdentity()), "commit", "-m", "Save Itonox notes");
    }
    const message = `Notes synced to ${branch}.`;
    let notes: Note[] | undefined;
    if (exists) {
      const commits = (
        await git("rev-parse", "--revs-only", "HEAD", "FETCH_HEAD")
      ).split("\n");
      const fetched = commits[commits.length - 1];
      if (commits.length === 2 && commits[0] === fetched) {
        return {
          notes: await load(),
          spaces: await loadSpaces(),
          tags: await loadTags(),
          message,
        };
      }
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
        await git("merge", "--abort");
        throw new Error(
          `Git sync stopped because both copies changed the same note: ${conflicts
            .split("\n")
            .join(", ")}`,
        );
      }
      if (await readOptional(path.join(repository, ".git", "MERGE_HEAD"))) {
        try {
          notes = await load();
        } catch (error) {
          await git("merge", "--abort");
          throw error;
        }
        await git(...mergeIdentity, "commit", "--no-edit");
      } else if ((await git("rev-parse", "--verify", "HEAD")) === fetched) {
        return {
          notes: await load(),
          spaces: await loadSpaces(),
          tags: await loadTags(),
          message,
        };
      }
    } else if (!changed) {
      let hasCommit = true;
      try {
        await git("rev-parse", "--verify", "HEAD");
      } catch {
        hasCommit = false;
      }
      if (!hasCommit)
        return {
          notes: [],
          spaces: await loadSpaces(),
          tags: await loadTags(),
          message: "There are no notes to sync yet.",
        };
    }
    await git("push", "--", remote, `HEAD:${ref}`);
    return {
      notes: notes ?? (await load()),
      spaces: await loadSpaces(),
      tags: await loadTags(),
      message,
    };
  }

  return {
    load,
    save,
    saveChanges,
    assetPath,
    writeAsset,
    removeAsset,
    loadSpaces,
    saveSpaces,
    loadTags,
    saveTags,
    loadPreferencesSync,
    savePreferences,
    getSyncSettings,
    configure,
    sync,
  };
}
