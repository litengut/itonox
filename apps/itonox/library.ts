import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import type {
  GitRemote,
  GitSettings,
  GitLogEntry,
  GitStatus,
  GitTestResult,
  NoteChanges,
  Preferences,
  PropertyMigration,
  PropertyConfig,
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
const folderName = (id: string) => {
  const name = encodeURIComponent(assertNoteId(id));
  if (name === assetsDirName) throw new Error("Invalid note ID.");
  return name;
};
const sourceFileName = "index.jsx";
const metaFileName = "node.json";
const stateFileName = "state.json";
/** An interactive note's own files, in `notes/<id>/assets`. */
const noteAssetsDirName = "assets";
/** Asset file names: one level, no hidden files, no path separators. */
const noteAssetPattern = /^[\w][\w .()-]{0,119}$/;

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
  if (
    !noteAssetPattern.test(name) ||
    name.includes("..") ||
    name.endsWith(".tmp")
  )
    throw new Error(
      "Use a plain asset file name, like chart.png (letters, digits, spaces, . _ - ( )).",
    );
  return name;
}
const spacesFileName = "spaces.json";
const tagsFileName = "tags.json";
const propertiesFileName = "properties.json";
const reservedNoteFiles = new Set([spacesFileName, tagsFileName, propertiesFileName]);
/**
 * Images and other binary files of notes live in `notes/assets`, named by the
 * SHA-256 of their contents, instead of inline base64 in the note JSON. Note
 * edits then leave the binaries untouched in Git, and a file used twice is
 * stored once.
 */
const assetsDirName = "assets";
const assetName = /^[0-9a-f]{64}\.[a-z0-9]{1,8}$/;
const tmpExclude = ":(glob,exclude)notes/**/*.tmp";
/** Whether a repository path is a note's JSON file (not settings or assets). */
const isNoteFile = (file: string) =>
  /^notes\/[^/]+\.json$/.test(file) &&
  !reservedNoteFiles.has(path.basename(file));
/** Folder of an interactive note a repository path lies in, if any. */
const interactiveFolder = (file: string) => {
  const match = /^notes\/([^/]+)\/./.exec(file);
  return match && match[1] !== assetsDirName && !match[1].startsWith(".")
    ? match[1]
    : null;
};
/**
 * The file that names the note a repository path belongs to: the note's JSON
 * file, or `node.json` of its interactive folder. Null for settings and assets.
 */
const noteKey = (file: string) => {
  if (isNoteFile(file)) return file;
  const folder = interactiveFolder(file);
  return folder ? `notes/${folder}/${metaFileName}` : null;
};
/**
 * Files a synced branch may contain: note JSON files, shared assets, and
 * interactive note folders with their source, settings, state, and assets.
 */
export const syncedFilePattern =
  /^notes\/(?:[\w.!'()%~-]+\.json|assets\/[0-9a-f]{64}\.[a-z0-9]{1,8}|(?!\.\.?\/)[\w.!'()%~-]+\/(?:index\.jsx|node\.json|state\.json|assets\/[\w][\w .()-]*))$/;
const extensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "application/pdf": "pdf",
};
type StoredFile = Record<string, unknown> & {
  dataURL?: unknown;
  mimeType?: unknown;
  asset?: unknown;
};
/** Asset names a note's JSON (as stored on disk) refers to. */
function assetRefs(note: { files?: unknown } | null) {
  const files =
    note?.files && typeof note.files === "object"
      ? Object.values(note.files as Record<string, StoredFile>)
      : [];
  return files.flatMap((file) =>
    typeof file?.asset === "string" && assetName.test(file.asset)
      ? [file.asset]
      : [],
  );
}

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

function writeJson(file: string, value: unknown) {
  return writeAtomic(file, JSON.stringify(value, null, 2) + "\n");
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
    typeof note.files !== "object" ||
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
    meta:
      JSON.stringify({ ...fields, meta: interactive?.meta ?? {} }, null, 2) +
      "\n",
    source: interactive?.source ?? "",
    state:
      interactive?.state && Object.keys(interactive.state).length
        ? JSON.stringify(interactive.state, null, 2) + "\n"
        : null,
  };
}

/**
 * Points the library at `to`. An existing Nox library there is opened as is
 * ("opened"); otherwise `to` must be empty or missing and the library at
 * `from` is moved there ("moved").
 */
export async function moveLibrary(from: string, to: string) {
  from = path.resolve(from);
  to = path.resolve(to);
  if (from === to) return "unchanged" as const;
  const inside = (parent: string, child: string) =>
    !path.relative(parent, child).startsWith("..");
  if (inside(from, to) || inside(to, from)) {
    throw new Error("Choose a folder outside the current notes folder.");
  }
  if (await exists(path.join(to, "notes"))) return "opened" as const;
  if (await exists(to)) {
    const entries = (await fs.readdir(to)).filter(
      (name) => name !== ".DS_Store",
    );
    if (entries.length) {
      throw new Error(
        "Choose an empty folder or a folder that already holds Nox notes.",
      );
    }
    await fs.rm(to, { recursive: true, force: true });
  }
  if (await exists(from)) await relocateLibrary(from, to);
  else await fs.mkdir(to, { recursive: true, mode: 0o700 });
  return "moved" as const;
}

/** Moves the library from `from` to `to` unless `to` already exists. */
async function relocateLibrary(from: string, to: string) {
  if (path.resolve(from) === path.resolve(to)) return;
  if (await exists(to)) return;
  if (!(await exists(from))) return;
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rename(from, to);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "EXDEV") throw cause;
    // Different volume: copy, then remove the original.
    await fs.cp(from, to, { recursive: true, errorOnExist: true });
    await fs.rm(from, { recursive: true, force: true });
  }
}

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

async function exists(file: string) {
  try {
    await fs.lstat(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param userData app data folder (preferences, sync settings).
 * @param repository folder holding the notes library; defaults to
 *   `<userData>/library`. Libraries left in the default location are moved here.
 */
export function createLibrary(
  userData: string,
  repository = path.join(userData, "library"),
) {
  const directory = path.join(repository, "notes");
  const assetsDir = path.join(directory, assetsDirName);
  /** Data URLs of assets already read or written, by asset name. */
  const assetCache = new Map<string, string>();
  const spacesFile = path.join(directory, spacesFileName);
  const tagsFile = path.join(directory, tagsFileName);
  const propertiesFile = path.join(directory, propertiesFileName);
  const preferencesFile = path.join(userData, "preferences.json");
  const settings = path.join(userData, "git-sync.json");
  const syncStateFile = path.join(userData, "git-sync-state.json");

  let relocated: Promise<void> | undefined;
  async function initialize() {
    relocated ??= relocateLibrary(
      path.join(userData, "library"),
      repository,
    ).catch((error) => {
      relocated = undefined;
      throw error;
    });
    await relocated;
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    if (!(await fs.lstat(directory)).isDirectory()) {
      throw new Error("The notes directory must be a regular directory.");
    }
  }

  /** The note as written to disk: binary files moved out to `notes/assets`. */
  async function toStored(note: Note) {
    const files: Record<string, unknown> = {};
    for (const [id, file] of Object.entries(note.files)) {
      const dataURL: unknown = file?.dataURL;
      const match =
        typeof dataURL === "string" &&
        /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]*)$/.exec(dataURL);
      // Kept inline when it would not come back byte for byte.
      if (!match || match[1] !== file.mimeType) {
        files[id] = file;
        continue;
      }
      const bytes = Buffer.from(match[2], "base64");
      const hash = createHash("sha256").update(bytes).digest("hex");
      const name = `${hash}.${extensions[match[1]] ?? "bin"}`;
      const target = path.join(assetsDir, name);
      if (!(await exists(target))) {
        await fs.mkdir(assetsDir, { recursive: true, mode: 0o700 });
        await fs.writeFile(target + ".tmp", bytes, { mode: 0o600 });
        await fs.rename(target + ".tmp", target);
      }
      assetCache.set(name, dataURL as string);
      const { dataURL: _inline, ...rest } = file;
      files[id] = { ...rest, asset: name };
    }
    return { ...note, files };
  }

  /** The note as the app uses it: asset references turned back into data URLs. */
  async function hydrate(note: Note) {
    const files: Record<string, unknown> = {};
    for (const [id, file] of Object.entries(
      note.files as Record<string, StoredFile>,
    )) {
      const { asset, ...rest } = file ?? {};
      if (asset === undefined) {
        files[id] = file;
        continue;
      }
      if (typeof asset !== "string" || !assetName.test(asset)) continue;
      let dataURL = assetCache.get(asset);
      if (!dataURL) {
        const bytes = await fs
          .readFile(path.join(assetsDir, asset))
          .catch(() => null);
        // A missing asset shows as a missing image instead of failing the load.
        if (!bytes || typeof rest.mimeType !== "string") continue;
        dataURL = `data:${rest.mimeType};base64,${bytes.toString("base64")}`;
        assetCache.set(asset, dataURL);
      }
      files[id] = { ...rest, dataURL };
    }
    return { ...note, files } as Note;
  }

  const noteJson = async (note: Note) =>
    JSON.stringify(await toStored(note), null, 2) + "\n";

  /** Asset names every note refers to; `complete` is false if a note could not be read. */
  async function referencedAssets() {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const names = new Set<string>();
    let complete = true;
    for (const entry of entries) {
      if (!entry.isFile() || !isNoteFile(`notes/${entry.name}`)) continue;
      const note = parseJson(
        (await readOptional(path.join(directory, entry.name))) ?? "",
      );
      if (!note) complete = false;
      for (const name of assetRefs(note)) names.add(name);
    }
    return { names, complete };
  }

  /** Deletes assets no note refers to any more (they stay in Git history). */
  async function pruneAssets() {
    await initialize();
    const files = await fs.readdir(assetsDir).catch(() => [] as string[]);
    if (!files.length) return;
    const { names, complete } = await referencedAssets();
    if (!complete) return;
    for (const file of files) {
      if (!names.has(file)) {
        await fs.rm(path.join(assetsDir, file), { force: true });
        assetCache.delete(file);
      }
    }
  }

  async function load() {
    await initialize();
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const files = entries.filter(
      (entry) =>
        (entry.name.endsWith(".json") &&
          !reservedNoteFiles.has(entry.name) &&
          entry.isFile()) ||
        (entry.isDirectory() &&
          entry.name !== assetsDirName &&
          !entry.name.startsWith(".")),
    );
    const notes: (Note | null)[] = new Array(files.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(16, files.length) }, async () => {
        while (next < files.length) {
          const index = next++;
          const name = files[index].name;
          if (files[index].isDirectory()) {
            notes[index] = await loadInteractive(name);
            continue;
          }
          const file = path.join(directory, name);
          const contents = await readOptional(file);
          const stored =
            contents === null ? null : validateNote(parseJson(contents), name);
          if (!stored) {
            notes[index] = null;
            continue;
          }
          const note = await hydrate(stored);
          // Notes saved before assets existed: move their inline files out once.
          if (assetRefs(stored).length < Object.keys(stored.files).length) {
            const json = await noteJson(note);
            if (json !== contents) await writeAtomic(file, json);
          }
          notes[index] = note;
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
    try {
      if (!note || folderName(note.id) !== name) return null;
    } catch {
      return null;
    }
    delete (note as { meta?: unknown }).meta;
    note.interactive = {
      source: source ?? "",
      meta: parseMeta(fields.meta),
      ...(assets.length && { assets }),
      ...(state &&
        typeof state === "object" &&
        !Array.isArray(state) && { state }),
    };
    return note;
  }

  async function listAssetsIn(folder: string) {
    try {
      const entries = await fs.readdir(path.join(folder, noteAssetsDirName), {
        withFileTypes: true,
      });
      return entries
        .filter(
          (entry) =>
            entry.isFile() &&
            noteAssetPattern.test(entry.name) &&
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
      if (reservedNoteFiles.has(filename(note.id).toLowerCase())) throw new Error("Reserved note ID.");
      await writeAtomic(
        path.join(directory, filename(note.id)),
        await noteJson(note),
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
    if (!reservedNoteFiles.has(filename(id).toLowerCase()))
      await fs.rm(path.join(directory, filename(id)), { force: true });
    if (encodeURIComponent(id) === assetsDirName) return;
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
      noteAssetsDirName,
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
    await writeJson(spacesFile, spaces);
  }

  async function loadPropertyConfig() {
    await initialize();
    const raw = await readOptional(propertiesFile);
    if (raw !== null && !Array.isArray(parseJson(raw)?.definitions))
      throw new Error("Cannot read properties.json. Check the file before reopening the library.");
    return raw ?? readOptional(tagsFile);
  }

  async function savePropertyConfig(config: PropertyConfig) {
    await initialize();
    await writeJson(propertiesFile, config);
  }

  async function migrateProperties({ config, notes }: PropertyMigration) {
    await initialize();
    if (!config.definitions || config.version !== 2) throw new Error("Missing property definitions.");
    const backup = path.join(userData, "property-backups", randomUUID());
    const changes: { file: string; copy: string; properties: Note["properties"] }[] = [];
    for (const note of notes) {
      const relative = note.kind === "interactive"
        ? path.join(folderName(note.id), metaFileName)
        : filename(note.id);
      if (reservedNoteFiles.has(relative.toLowerCase())) throw new Error("Invalid note ID.");
      const file = path.join(directory, relative);
      const original = await fs.readFile(file, "utf8");
      const stored = JSON.parse(original);
      if (stored.id !== note.id || !note.properties) throw new Error("Invalid note migration.");
      const current = JSON.stringify(stored.properties);
      if (!stored.tags && current === JSON.stringify(note.properties)) continue;
      if (current !== JSON.stringify(note.previousProperties) ||
          JSON.stringify(stored.tags) !== JSON.stringify(note.tags))
        throw new Error("Properties changed during migration. Reopen the library.");
      const copy = path.join(backup, relative);
      await fs.mkdir(path.dirname(copy), { recursive: true, mode: 0o700 });
      await writeAtomic(copy, original);
      changes.push({ file, copy, properties: note.properties });
    }
    // Back up every affected file before replacing the first. Writing the
    // catalog first lets interrupted upgrades resume from remaining legacy notes.
    for (const source of [tagsFile, propertiesFile]) {
      const raw = await readOptional(source);
      if (raw === null) continue;
      await fs.mkdir(backup, { recursive: true, mode: 0o700 });
      await writeAtomic(path.join(backup, path.basename(source)), raw);
    }
    // Keep v1 until nested legacy tags have been converted. After an interruption
    // the next load must still scan properties.tags, even without top-level tags.
    const upgrading = notes.some(note => note.previousProperties && !note.tags);
    if (upgrading) await writeJson(propertiesFile, { ...config, version: 1 });
    else await savePropertyConfig(config);
    for (const { file, copy, properties } of changes) {
      const original = await fs.readFile(copy, "utf8");
      if (original !== await fs.readFile(file, "utf8"))
        throw new Error("A note changed during migration. Reopen the library.");
      const { tags, ...fields } = JSON.parse(original);
      await writeJson(file, { ...fields, properties });
    }
    if (upgrading) await savePropertyConfig(config);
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
    await writeJson(preferencesFile, prefs);
  }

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
      identity = [
        "-c",
        "user.name=Nox",
        "-c",
        "user.email=itonox@localhost",
      ];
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
    const head = await git("rev-parse", "--verify", "-q", "HEAD").catch(() => "");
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
    const args = ["log", "-n", count, "--format=%H%x1f%ct%x1f%an%x1f%s%x1e", "HEAD"];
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
        if (!local.definitions || !remote.definitions || local.version !== 2 || remote.version !== 2)
          throw new Error("Cannot merge incompatible property definitions.");
        // Keep local settings on a conflict, but retain IDs used by remote notes.
        const merged = new Map(local.definitions.map(def => [def.id, def]));
        for (const def of remote.definitions) {
          const current = merged.get(def.id);
          if (!current) merged.set(def.id, def);
          else if (current.type !== def.type || current.itemType !== def.itemType)
            throw new Error(`Conflicting types for property “${def.name}”. Resolve the type before syncing.`);
          else if (def.options) {
            const ids = new Set(current.options?.map(option => option.id));
            const extra = def.options.filter(option => !ids.has(option.id));
            if (extra.length) current.options = [...(current.options ?? []), ...extra];
          }
        }
        await keep(JSON.stringify({ ...local, definitions: [...merged.values()] }, null, 2) + "\n");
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

  async function sync() {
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
          propertyConfig: await loadPropertyConfig(),
          message: summary(),
        };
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
          notes = await load();
        } catch (error) {
          await git("merge", "--abort");
          throw error;
        }
        await git(...mergeIdentity, "commit", "--no-edit");
      } else if ((await git("rev-parse", "--verify", "HEAD")) === fetched) {
        // Fast-forward: everything came from the remote.
        received = await countReceived();
        return {
          notes: await load(),
          spaces: await loadSpaces(),
          propertyConfig: await loadPropertyConfig(),
          message: summary(),
        };
      }
      received = await countReceived();
    } else if (!head) {
      return {
        notes: [],
        spaces: await loadSpaces(),
        propertyConfig: await loadPropertyConfig(),
        message: "There are no notes to sync yet.",
      };
    }
    await git("push", "--", remote, `HEAD:${ref}`);
    return {
      notes: notes ?? (await load()),
      spaces: await loadSpaces(),
      propertyConfig: await loadPropertyConfig(),
      message: summary(),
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
    loadPropertyConfig,
    savePropertyConfig,
    migrateProperties,
    loadPreferencesSync,
    savePreferences,
    getSyncSettings,
    configure,
    sync,
    autoCommit,
    history,
    syncStatus,
    testRemote,
  };
}
