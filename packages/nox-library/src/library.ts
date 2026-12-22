import { isRecord } from "@nox/core/guards";
import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type {
  NoteChanges,
  NoteMigrationResult,
  Preferences,
  PropertyMigration,
  PropertyConfig,
} from "./types";
import type { Note } from "@nox/core/notes/types";
import type { SpacesState } from "@nox/core/spaces";
import type { NotesLibrary } from "@nox/core/storage";
import {
  componentProps,
  magicTagsMigration,
  migrateNoteFile,
  noteToFile,
  type DroppedNoteData,
} from "./noteFile";
import {
  parseMarkdownNote,
  preferredNoteFilename,
  serializeMarkdownNote,
} from "./markdownFile";
import { migrateSpacesFile, spacesToFile } from "./spacesFile";

export const filename = (id: string) =>
  encodeURIComponent(assertNoteId(id)) + ".json";
/** Interactive notes are folders named by their encoded ID. */
export const folderName = (id: string) => {
  const name = encodeURIComponent(assertNoteId(id));
  if (name === assetsDirName || name === componentsDirName)
    throw new Error("Invalid note ID.");
  return name;
};
const sourceFileName = "index.jsx";
export const metaFileName = "node.json";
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
export const propertiesFileName = "properties.json";
export const reservedNoteFiles = new Set([
  spacesFileName,
  tagsFileName,
  propertiesFileName,
]);
/**
 * The old component library format, `notes/components/<Name>/index.jsx` and
 * `component.json`. Components are interactive notes now; `load` moves these
 * folders into notes once, and sync still accepts them from older devices.
 */
export const componentsDirName = "components";
export const componentMetaFileName = "component.json";
const componentNamePattern = /^[A-Z][A-Za-z0-9]{0,63}$/;
/** Name of the component a repository path belongs to, if any. */
export const componentOf = (file: string) =>
  /^notes\/components\/([A-Z][A-Za-z0-9]{0,63})\/(?:index\.jsx|component\.json)$/.exec(
    file,
  )?.[1] ?? null;

/**
 * Images and other binary files of notes live in `notes/assets`, named by the
 * SHA-256 of their contents, instead of inline base64 in the note JSON. Note
 * edits then leave the binaries untouched in Git, and a file used twice is
 * stored once.
 */
export const assetsDirName = "assets";
const assetName = /^[0-9a-f]{64}\.[a-z0-9]{1,8}$/;
export const tmpExclude = ":(glob,exclude)notes/**/*.tmp";
/** Whether a repository path is a note file (`.md`, `.excalidraw.json`, or `.json`, not settings or assets). */
export const isNoteFile = (file: string) =>
  /^notes\/[^/]+\.(?:json|md)$/.test(file) &&
  !reservedNoteFiles.has(path.basename(file));
/** Folder of an interactive note a repository path lies in, if any. */
export const interactiveFolder = (file: string) => {
  const match = /^notes\/([^/]+)\/./.exec(file);
  return match &&
    match[1] !== assetsDirName &&
    match[1] !== componentsDirName &&
    !match[1].startsWith(".")
    ? match[1]
    : null;
};
/**
 * The file that names the note a repository path belongs to: the note's JSON
 * file, or `node.json` of its interactive folder. Null for settings and assets.
 */
export const noteKey = (file: string) => {
  if (isNoteFile(file)) return file;
  const component = componentOf(file);
  if (component)
    return `notes/${componentsDirName}/${component}/${componentMetaFileName}`;
  const folder = interactiveFolder(file);
  return folder ? `notes/${folder}/${metaFileName}` : null;
};
/**
 * Files a synced branch may contain: note `.md` / `.excalidraw.json` / `.json` files,
 * shared assets, and interactive note folders with their source, settings, state, and assets.
 */
export const syncedFilePattern =
  /^notes\/(?:(?!\.\.)[^/]+\.(?:json|md)|assets\/[0-9a-f]{64}\.[a-z0-9]{1,8}|components\/[A-Z][A-Za-z0-9]{0,63}\/(?:index\.jsx|component\.json)|(?!\.\.?\/)[\w.!'()%~-]+\/(?:index\.jsx|node\.json|state\.json|assets\/[\w][\w .()-]*))$/;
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
/** The file entries of a note's JSON (as stored on disk), skipping malformed ones. */
function storedFiles(files: unknown): [string, StoredFile][] {
  if (!isRecord(files)) return [];
  return Object.entries(files).flatMap(([id, file]): [string, StoredFile][] =>
    isRecord(file) ? [[id, file]] : [],
  );
}

/** Asset names a note's JSON (as stored on disk) refers to. */
function assetRefs(note: { files?: unknown } | null) {
  return storedFiles(note?.files).flatMap(([, file]) =>
    typeof file.asset === "string" && assetName.test(file.asset)
      ? [file.asset]
      : [],
  );
}

export async function readOptional(file: string) {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function writeAtomic(file: string, text: string) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.writeFile(file + ".tmp", text, { mode: 0o600 });
  await fs.rename(file + ".tmp", file);
}

export function writeJson(file: string, value: unknown) {
  return writeAtomic(file, JSON.stringify(value, null, 2) + "\n");
}

export function parseJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Whether two values serialize to the same JSON: same types, same keys in the
 * same order, same primitives. Conservative: anything unusual compares unequal.
 */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameJson(item, b[index]));
  }
  if (Array.isArray(b)) return false;
  const left = Object.entries(a);
  const right = Object.entries(b);
  if (left.length !== right.length) return false;
  return left.every(
    ([key, value], index) =>
      key === right[index][0] && sameJson(value, right[index][1]),
  );
}

/** The note's content fields: everything but `id` and `properties`. */
function dataOf(note: Note): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(note).filter(([key]) => key !== "id" && key !== "properties"),
  );
}

/** The kind of a note read from disk (`properties.kind`). */
const kindOf = (note: Note) => note.properties.kind;

/**
 * Reads the parsed JSON of a note file (`.json`, `.excalidraw.json`, or legacy
 * interactive `node.json`). Supports both title-named files (where `raw.id` is
 * the note's ID) and legacy `<id>.json` files.
 */
export function readNoteFile(
  raw: unknown,
  name?: string,
  preserveTags = false,
): { note: Note; migrated: boolean; dropped: DroppedNoteData } | null {
  let id: string;
  try {
    const decoded =
      isRecord(raw) && typeof raw.id === "string" && raw.id.trim()
        ? raw.id.trim()
        : null;
    if (decoded) {
      id = decoded;
    } else if (name !== undefined) {
      id = decodeURIComponent(name.replace(/(?:\.excalidraw)?\.json$/, ""));
    } else {
      return null;
    }
    const { note, migrated, dropped } = migrateNoteFile(raw, {
      id,
      now: Date.now(),
      preserveTags,
    });
    return {
      note: { ...note.data, id: note.id, properties: note.properties },
      migrated,
      dropped,
    };
  } catch {
    return null;
  }
}

/** Parse either a `.md` (YAML frontmatter) or `.json`/`.excalidraw.json` note text. */
export function parseNoteText(
  text: string,
  name?: string,
  preserveTags = false,
): { note: Note; migrated: boolean; dropped: DroppedNoteData } | null {
  if (name?.endsWith(".md") || (!name && text.trimStart().startsWith("---\n"))) {
    const parsed = parseMarkdownNote(text, name);
    if (!parsed) return null;
    return { note: parsed.note, migrated: parsed.migrated, dropped: {} };
  }
  return readNoteFile(parseJson(text), name, preserveTags);
}

/** Serialize a note to its on-disk text (`.md` with YAML frontmatter for Markdown, Excalidraw JSON for Canvas). */
export function serializeNoteText(note: Note): string {
  if (kindOf(note) === "markdown") {
    return serializeMarkdownNote(note);
  }
  return JSON.stringify(noteToFile(note), null, 2) + "\n";
}

/** Title of a note file's raw text (`.md` or `.json`), or "" when missing. */
export function noteTextTitle(text: string, name?: string): string {
  if (name?.endsWith(".md") || text.trimStart().startsWith("---\n")) {
    const parsed = parseMarkdownNote(text, name);
    const title = parsed?.note.properties.title;
    return typeof title === "string" ? title : "";
  }
  return noteFileTitle(parseJson(text));
}

/** Modified timestamp of a note file's raw text (`.md` or `.json`), or 0 when unknown. */
export function noteTextModified(text: string, name?: string): number {
  if (name?.endsWith(".md") || text.trimStart().startsWith("---\n")) {
    const parsed = parseMarkdownNote(text, name);
    const modified = parsed?.note.properties.modified;
    return typeof modified === "number" && Number.isFinite(modified) ? modified : 0;
  }
  return noteFileModified(parseJson(text));
}

export function hasMigratedTags(config: unknown): boolean {
  return isRecord(config) && Array.isArray(config.migrated) && config.migrated.includes(magicTagsMigration);
}

/** The title of a note file's JSON, in either format ("" when missing). */
export function noteFileTitle(raw: unknown): string {
  if (!isRecord(raw)) return "";
  const title = raw.version === 2 && isRecord(raw.properties) ? raw.properties.title : raw.title;
  return typeof title === "string" ? title : "";
}

/** When a note file's JSON last changed (epoch ms), in either format; 0 when unknown. */
export function noteFileModified(raw: unknown): number {
  if (!isRecord(raw)) return 0;
  const modified = raw.version === 2 && isRecord(raw.properties) ? raw.properties.modified : raw.updated;
  return typeof modified === "number" && Number.isFinite(modified) ? modified : 0;
}

/** `node.json` (version 2) and `index.jsx` of an interactive note. */
function interactiveFiles(note: Note) {
  const data = dataOf(note);
  const meta = isRecord(data.meta) ? data.meta : {};
  return {
    meta:
      JSON.stringify(noteToFile({ id: note.id, properties: note.properties, meta }), null, 2) +
      "\n",
    source: typeof data.source === "string" ? data.source : "",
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

export async function exists(file: string) {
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
  const componentsDir = path.join(directory, componentsDirName);
  /** Bounded LRU of asset data URLs in memory so large libraries don't bloat main-process RAM. */
  const maxAssetCacheEntries = 32;
  const maxAssetCacheBytes = 16 * 1024 * 1024;
  const assetCache = new Map<string, string>();
  let assetCacheBytes = 0;
  function getCachedAsset(name: string) {
    const value = assetCache.get(name);
    if (value === undefined) return undefined;
    assetCache.delete(name);
    assetCache.set(name, value);
    return value;
  }
  function deleteCachedAsset(name: string) {
    const existing = assetCache.get(name);
    if (existing !== undefined) {
      assetCacheBytes -= existing.length;
      assetCache.delete(name);
    }
  }
  function setCachedAsset(name: string, value: string) {
    deleteCachedAsset(name);
    if (value.length > maxAssetCacheBytes / 2) return;
    assetCache.set(name, value);
    assetCacheBytes += value.length;
    while (
      assetCache.size > maxAssetCacheEntries ||
      assetCacheBytes > maxAssetCacheBytes
    ) {
      const oldest = assetCache.keys().next().value;
      if (oldest === undefined) break;
      deleteCachedAsset(oldest);
    }
  }
  const spacesFile = path.join(directory, spacesFileName);
  const propertiesFile = path.join(directory, propertiesFileName);
  const preferencesFile = path.join(userData, "preferences.json");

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
  async function toStored(note: Note): Promise<Note> {
    const stored = Reflect.get(note, "files");
    if (!isRecord(stored)) return note;
    const files: Record<string, unknown> = {};
    for (const [id, file] of Object.entries(stored)) {
      if (!isRecord(file)) continue;
      const dataURL = file.dataURL;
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
      setCachedAsset(name, dataURL);
      const { dataURL: _inline, ...rest } = file;
      files[id] = { ...rest, asset: name };
    }
    const patch = { files };
    return { ...note, ...patch };
  }

  /** Reads in flight, so a shared asset is read and encoded once per load. */
  const assetReads = new Map<string, Promise<string | null>>();
  function readAssetDataURL(asset: string, mimeType: string) {
    const cached = getCachedAsset(asset);
    if (cached) return Promise.resolve(cached);
    const key = `${asset}\0${mimeType}`;
    let read = assetReads.get(key);
    if (!read) {
      read = fs
        .readFile(path.join(assetsDir, asset))
        .then((bytes) => {
          const dataURL = `data:${mimeType};base64,${bytes.toString("base64")}`;
          setCachedAsset(asset, dataURL);
          return dataURL;
        })
        .catch(() => null)
        .finally(() => assetReads.delete(key));
      assetReads.set(key, read);
    }
    return read;
  }

  /** The note as the app uses it: asset references turned back into data URLs. */
  async function hydrate(note: Note): Promise<Note> {
    const stored = Reflect.get(note, "files");
    if (!isRecord(stored)) return note;
    const entries = await Promise.all(
      storedFiles(stored).map(async ([id, file]) => {
        const { asset, ...rest } = file;
        if (asset === undefined) return [id, file] as const;
        if (typeof asset !== "string" || !assetName.test(asset)) return null;
        // A missing asset shows as a missing image instead of failing the load.
        const dataURL =
          typeof rest.mimeType === "string"
            ? await readAssetDataURL(asset, rest.mimeType)
            : getCachedAsset(asset);
        return dataURL ? ([id, { ...rest, dataURL }] as const) : null;
      }),
    );
    const files: Record<string, unknown> = {};
    for (const entry of entries) if (entry) files[entry[0]] = entry[1];
    const patch = { files };
    return { ...note, ...patch };
  }

  /**
   * Tracks each non-interactive note's current filename on disk (`id -> filename`),
   * with reverse indexes by exact and lowercased filename. Every change goes
   * through `trackFile` / `untrackFile` so the three maps never drift.
   */
  const fileById = new Map<string, string>();
  const idsByFile = new Map<string, Set<string>>();
  const idsByLowerFile = new Map<string, Set<string>>();

  function addTo(index: Map<string, Set<string>>, key: string, id: string) {
    const ids = index.get(key);
    if (ids) ids.add(id);
    else index.set(key, new Set([id]));
  }

  function removeFrom(index: Map<string, Set<string>>, key: string, id: string) {
    const ids = index.get(key);
    if (!ids) return;
    ids.delete(id);
    if (!ids.size) index.delete(key);
  }

  function untrackFile(id: string) {
    const file = fileById.get(id);
    if (file === undefined) return;
    fileById.delete(id);
    removeFrom(idsByFile, file, id);
    removeFrom(idsByLowerFile, file.toLowerCase(), id);
  }

  function trackFile(id: string, file: string) {
    untrackFile(id);
    fileById.set(id, file);
    addTo(idsByFile, file, id);
    addTo(idsByLowerFile, file.toLowerCase(), id);
  }

  /** Files a note no longer uses, kept until they are really gone from disk. */
  const staleFiles = new Map<string, Set<string>>();

  /** Whether `name` is on disk as the file of a note that is still there. */
  async function isCurrentFile(name: string) {
    if (idsByFile.has(name)) return true;
    // "Plan.md" and "plan.md" are one file on a case-insensitive disk.
    for (const id of idsByLowerFile.get(name.toLowerCase()) ?? []) {
      const [stale, current] = await Promise.all(
        [name, fileOf(id)].map((file) =>
          fs.stat(path.join(directory, file)).catch(() => null),
        ),
      );
      if (stale && current && stale.dev === current.dev && stale.ino === current.ino)
        return true;
    }
    return false;
  }

  /** Deletes the note's old files; one that fails is tried again next time. */
  async function removeStaleFiles(id: string) {
    const stale = staleFiles.get(id);
    if (!stale) return;
    for (const name of stale) {
      if (!reservedNoteFiles.has(name.toLowerCase()) && !(await isCurrentFile(name)))
        await fs.rm(path.join(directory, name), { force: true });
      stale.delete(name);
    }
    staleFiles.delete(id);
  }

  function chooseFilename(note: Note): string {
    const candidate = preferredNoteFilename(note, false);
    const lower = candidate.toLowerCase();
    const owners = idsByLowerFile.get(lower);
    const takenByOther =
      reservedNoteFiles.has(lower) ||
      (owners !== undefined && (owners.size > 1 || !owners.has(note.id)));
    if (!takenByOther) return candidate;
    return preferredNoteFilename(note, true);
  }

  /** Current filename on disk for `id` (e.g. `My-Note.md` or `Diagram.excalidraw.json`). */
  function fileOf(id: string): string {
    return fileById.get(id) ?? filename(id);
  }

  /** Note ID for a filename currently in `notes/` (falls back to decoded stem). */
  function idOf(name: string): string {
    const base = path.basename(name);
    const tracked = idsByFile.get(base)?.values().next().value;
    if (tracked !== undefined) return tracked;
    return decodeURIComponent(base.replace(/(?:\.excalidraw)?\.json$|\.md$/, ""));
  }

  const inlineDataImage = /data:(image\/(?:png|jpeg|jpg|gif|webp|avif|bmp|svg\+xml));base64,([A-Za-z0-9+/=]{64,})/g;

  async function replaceInlineImagesInString(value: string): Promise<string> {
    if (!value.includes("data:image/")) return value;
    const matches = [...value.matchAll(inlineDataImage)];
    if (!matches.length) return value;
    let result = value;
    for (const match of matches) {
      const [full, rawMime, b64] = match;
      const mime = rawMime.toLowerCase() === "image/jpg" ? "image/jpeg" : rawMime.toLowerCase();
      const asset = await writeSharedAsset(Buffer.from(b64, "base64"), mime);
      result = result.replace(full, `nox://assets/${asset}`);
    }
    return result;
  }

  /** Move any inline base64 images inside a Markdown note's text or properties into `notes/assets/`. */
  async function extractMarkdownBase64Assets(note: Note): Promise<Note> {
    const rawText = Reflect.get(note, "text");
    const nextText =
      typeof rawText === "string"
        ? await replaceInlineImagesInString(rawText)
        : rawText;
    const propsJson = JSON.stringify(note.properties);
    const nextProps = propsJson.includes("data:image/")
      ? (JSON.parse(await replaceInlineImagesInString(propsJson)) as Note["properties"])
      : note.properties;
    if (nextText === rawText && nextProps === note.properties) return note;
    return { ...note, properties: nextProps, ...(typeof nextText === "string" && { text: nextText }) };
  }

  /** A note file's text: YAML frontmatter `.md` for Markdown, Excalidraw `.excalidraw.json` for Canvas. */
  const noteTextForDisk = async (note: Note) => {
    if (kindOf(note) === "markdown") {
      return serializeMarkdownNote(await extractMarkdownBase64Assets(note));
    }
    return JSON.stringify(noteToFile(await toStored(note)), null, 2) + "\n";
  };

  /** Save a binary file into `notes/assets/<sha256>.<ext>` and return its asset filename. */
  async function writeSharedAsset(
    data: Uint8Array,
    mimeType: string,
  ): Promise<string> {
    await initialize();
    const ext = extensions[mimeType.toLowerCase()] ?? "bin";
    const hash = createHash("sha256").update(data).digest("hex");
    const name = `${hash}.${ext}`;
    const target = path.join(assetsDir, name);
    if (!(await exists(target))) {
      await fs.mkdir(assetsDir, { recursive: true, mode: 0o700 });
      await fs.writeFile(target + ".tmp", data, { mode: 0o600 });
      await fs.rename(target + ".tmp", target);
    }
    return name;
  }

  /** Absolute path of a shared library asset in `notes/assets/`. */
  function sharedAssetPath(name: string): string {
    if (!assetName.test(name)) throw new Error("Invalid shared asset name.");
    return path.join(assetsDir, name);
  }

  /** Asset names every note refers to; `complete` is false if a note could not be read. */
  async function referencedAssets() {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const names = new Set<string>();
    let complete = true;
    const mdAssetPattern = /(?:nox|itonox):\/\/assets\/([0-9a-f]{64}\.[a-z0-9]{1,8})/g;
    const files = entries.filter(
      (entry) => entry.isFile() && isNoteFile(`notes/${entry.name}`),
    );
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(16, files.length) }, async () => {
        while (next < files.length) {
          const entry = files[next++];
          const rawText =
            (await readOptional(path.join(directory, entry.name))) ?? "";
          if (entry.name.endsWith(".md")) {
            for (const match of rawText.matchAll(mdAssetPattern)) {
              if (match[1]) names.add(match[1]);
            }
            continue;
          }
          const note = parseJson(rawText);
          if (!note) complete = false;
          for (const name of assetRefs(note)) names.add(name);
        }
      }),
    );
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
        deleteCachedAsset(file);
      }
    }
  }

  type LoadContext = { pending: Note[]; preserveTags: boolean };
  /** Writes one after another: two writes never share a temporary file. */
  let writes: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = writes.then(task);
    writes = next.catch(() => undefined);
    return next;
  };

  function reportDropped(id: string, dropped: DroppedNoteData) {
    if (dropped.blocks !== undefined || dropped.interactiveState !== undefined)
      console.warn(
        `Note ${id}: legacy synced state was not carried over (${
          [dropped.blocks !== undefined && "blocks", dropped.interactiveState !== undefined && "state.json"]
            .filter(Boolean)
            .join(", ")
        }).`,
      );
  }

  /** Reads a `.md`, `.excalidraw.json`, or legacy `.json` note file; null when invalid. */
  async function loadDiskNote(
    name: string,
    context: LoadContext,
    hydrateFiles = true,
  ): Promise<Note | null> {
    const contents = await readOptional(path.join(directory, name));
    if (contents === null) return null;

    if (name.endsWith(".md")) {
      const parsed = parseMarkdownNote(contents, name);
      if (!parsed) return null;
      trackFile(parsed.note.id, name);
      if (parsed.migrated || contents.includes("data:image/")) {
        context.pending.push(parsed.note);
      }
      return parsed.note;
    }

    const raw = parseJson(contents);
    const read = readNoteFile(raw, name, context.preserveTags);
    if (!read) return null;
    reportDropped(read.note.id, read.dropped);
    trackFile(read.note.id, name);

    // Notes saved before assets existed carry their images inline.
    const inline = storedFiles(Reflect.get(read.note, "files")).some(
      ([, file]) => file.asset === undefined && typeof file.dataURL === "string",
    );
    const kind = kindOf(read.note);
    const needsFormatMigration =
      kind === "markdown" ||
      (kind === "canvas" &&
        (!name.endsWith(".excalidraw.json") ||
          !(isRecord(raw) && raw.type === "excalidraw")));
    // Migrate the stored data, including references that cannot be hydrated yet.
    if (read.migrated || inline || needsFormatMigration) {
      context.pending.push(read.note);
    }
    return hydrateFiles ? hydrate(read.note) : read.note;
  }

  const load = () => serial(loadUnlocked);

  // Both load and full save own the write queue for the entire migration.
  async function scanNotesUnlocked(hydrateFiles: boolean) {
    await initialize();
    const config = parseJson((await readOptional(propertiesFile)) ?? "");
    const context: LoadContext = {
      pending: [],
      preserveTags: hasMigratedTags(config),
    };
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const files = entries.filter(
      (entry) =>
        ((entry.name.endsWith(".json") || entry.name.endsWith(".md")) &&
          !reservedNoteFiles.has(entry.name) &&
          entry.isFile()) ||
        (entry.isDirectory() &&
          entry.name !== assetsDirName &&
          entry.name !== componentsDirName &&
          !entry.name.startsWith(".")),
    );
    const notes: (Note | null)[] = new Array(files.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(16, files.length) }, async () => {
        while (next < files.length) {
          const index = next++;
          const name = files[index].name;
          notes[index] = files[index].isDirectory()
            ? await loadInteractive(name, context)
            : await loadDiskNote(name, context, hydrateFiles);
        }
      }),
    );
    const migratedComponents = await migrateComponents(notes);
    const loaded = [
      ...notes.filter((note): note is Note => note !== null),
      ...migratedComponents,
    ];
    let migrated = migratedComponents.length;
    let failed = 0;
    for (const note of context.pending) {
      try {
        await writeNote(note);
        migrated++;
      } catch (error) {
        failed++;
        console.warn(`Could not rewrite note ${note.id} in the new format:`, error);
      }
    }
    return { loaded, migrated, failed };
  }

  async function loadUnlocked() {
    return (await scanNotesUnlocked(true)).loaded;
  }

  const migrateNotes = (): Promise<NoteMigrationResult> =>
    serial(async () => {
      const { loaded, migrated, failed } = await scanNotesUnlocked(false);
      return { total: loaded.length, migrated, failed };
    });

  /**
   * Moves `notes/components/<Name>/` folders (the old component format) into
   * interactive notes marked as components, once. The note ID is
   * `component-<Name>`, so devices that migrate the same component end up
   * with the same note.
   */
  async function migrateComponents(existing: (Note | null)[]) {
    const entries = await fs
      .readdir(componentsDir, { withFileTypes: true })
      .catch(() => []);
    const migrated: Note[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !componentNamePattern.test(entry.name))
        continue;
      const folder = path.join(componentsDir, entry.name);
      const id = `component-${entry.name}`;
      const [source, json] = await Promise.all([
        readOptional(path.join(folder, sourceFileName)),
        readOptional(path.join(folder, componentMetaFileName)),
      ]);
      if (source === null) continue;
      if (!existing.some((note) => note?.id === id)) {
        const legacy = parseJson(json ?? "") ?? {};
        const props = componentProps(legacy.props);
        const updated =
          Number.isFinite(legacy.updated) && legacy.updated > 0
            ? (legacy.updated as number)
            : Date.now();
        const content = {
          source,
          meta: { component: props.length ? { props } : {} },
        };
        const note: Note = {
          ...content,
          id,
          properties: {
            title: entry.name,
            kind: "interactive",
            created: updated,
            modified: updated,
            ...(typeof legacy.description === "string" && legacy.description
              ? { description: legacy.description }
              : {}),
          },
        };
        await writeNote(note);
        migrated.push(note);
      }
      // Remove only the files the note now holds; anything else stays put.
      await Promise.all(
        [sourceFileName, componentMetaFileName].map((file) =>
          fs.rm(path.join(folder, file), { force: true }),
        ),
      );
      await fs.rmdir(folder).catch(() => {});
    }
    if (entries.length) await fs.rmdir(componentsDir).catch(() => {});
    return migrated;
  }

  /** Reads an interactive note's folder; null when it is not one. */
  async function loadInteractive(name: string, context: LoadContext): Promise<Note | null> {
    const folder = path.join(directory, name);
    const [metaText, source, stateText, assets] = await Promise.all([
      readOptional(path.join(folder, metaFileName)),
      readOptional(path.join(folder, sourceFileName)),
      readOptional(path.join(folder, stateFileName)),
      listAssetsIn(folder),
    ]);
    if (metaText === null) return null;
    const fields = parseJson(metaText);
    if (!isRecord(fields)) return null;
    const state = stateText === null ? null : parseJson(stateText);
    const legacy = fields.version === undefined;
    // The folder holds the rest of the note: its source and assets (and, in older libraries, the state).
    const read = readNoteFile(
      {
        ...fields,
        ...(legacy && { kind: "interactive" }),
        ...(legacy && isRecord(state) && { interactive: { state } }),
        source: source ?? "",
        ...(assets.length && { assets }),
      },
      name,
      context.preserveTags,
    );
    if (!read) return null;
    reportDropped(read.note.id, read.dropped);
    const { note } = read;
    if (kindOf(note) !== "interactive") {
      // A folder is an interactive note whatever its file says.
      note.properties = { ...note.properties, kind: "interactive" };
      context.pending.push(note);
    } else if (read.migrated) context.pending.push(note);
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

  /** Writes the note (`.md` with YAML frontmatter for Markdown, `.excalidraw.json` for Canvas). */
  async function writeNote(note: Note) {
    const interactive = kindOf(note) === "interactive";
    if (!interactive) {
      const target = chooseFilename(note);
      if (reservedNoteFiles.has(target.toLowerCase()))
        throw new Error("Reserved note filename.");
      const prev = fileById.get(note.id);
      const file = path.join(directory, target);
      const text = await noteTextForDisk(note);
      // Unchanged bytes stay untouched (no new mtime for Git or sync tools).
      if ((await readOptional(file)) !== text) await writeAtomic(file, text);
      trackFile(note.id, target);
      if (prev && prev !== target) addTo(staleFiles, note.id, prev);
      await removeStaleFiles(note.id);
      const legacy = filename(note.id);
      if (
        legacy !== target &&
        legacy !== prev &&
        !reservedNoteFiles.has(legacy.toLowerCase())
      ) {
        await fs.rm(path.join(directory, legacy), { force: true });
      }
      return;
    }
    const folder = path.join(directory, folderName(note.id));
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    const files = interactiveFiles(note);
    await writeAtomic(path.join(folder, sourceFileName), files.source);
    // node.json last: a folder counts as a note once it exists.
    await writeAtomic(path.join(folder, metaFileName), files.meta);
  }

  async function removeNote(id: string) {
    const tracked = fileById.get(id);
    untrackFile(id);
    if (tracked) addTo(staleFiles, id, tracked);
    await removeStaleFiles(id);
    const legacy = filename(id);
    if (legacy !== tracked && !reservedNoteFiles.has(legacy.toLowerCase())) {
      await fs.rm(path.join(directory, legacy), { force: true });
    }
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

  const save = (notes: Note[]) =>
    serial(async () => {
      const current = await loadUnlocked();
      const byId = new Map(current.map((note) => [note.id, note]));
      for (const note of notes) {
        const existing = byId.get(note.id);
        if (!existing || !sameJson(existing, note)) await writeNote(note);
        byId.delete(note.id);
      }
      for (const id of byId.keys()) await removeNote(id);
    });

  const saveChanges = ({ upserts, removed }: NoteChanges) =>
    serial(async () => {
      await initialize();
      for (const note of upserts) await writeNote(note);
      for (const id of removed) await removeNote(id);
    });

  async function loadSpaces(): Promise<SpacesState | null> {
    await initialize();
    const raw = await readOptional(spacesFile);
    if (raw === null) return null;
    const parsed = parseJson(raw);
    if (parsed === null) return null;
    const { state, migrated } = migrateSpacesFile(parsed);
    if (migrated) {
      try {
        await serial(() => writeJson(spacesFile, spacesToFile(state)));
      } catch (error) {
        console.warn("Could not rewrite spaces.json in the new format:", error);
      }
    }
    return state;
  }

  async function saveSpaces(spaces: SpacesState) {
    await initialize();
    await serial(() => writeJson(spacesFile, spacesToFile(spaces)));
  }

  async function loadPropertyConfig() {
    await initialize();
    const raw = await readOptional(propertiesFile);
    const parsed = raw === null ? null : parseJson(raw);
    if (
      raw !== null &&
      !Array.isArray(parsed?.properties) &&
      !Array.isArray(parsed?.definitions)
    )
      throw new Error(
        "Cannot read properties.json. Check the file before reopening the library.",
      );
    return raw;
  }

  async function savePropertyConfig(config: PropertyConfig) {
    await initialize();
    await writeJson(propertiesFile, config);
  }

  async function migrateProperties({ config, notes }: PropertyMigration) {
    await initialize();
    if (!config.properties || config.version !== 3)
      throw new Error("Missing property definitions.");
    const raw = await readOptional(propertiesFile);
    const preserveTags = hasMigratedTags(parseJson(raw ?? ""));
    const backup = path.join(userData, "property-backups", randomUUID());
    const changes: {
      id: string;
      file: string;
      copy: string;
      properties: Note["properties"];
    }[] = [];
    for (const note of notes) {
      const relative =
        note.kind === "interactive"
          ? path.join(folderName(note.id), metaFileName)
          : filename(note.id);
      if (reservedNoteFiles.has(relative.toLowerCase()))
        throw new Error("Invalid note ID.");
      const file = path.join(directory, relative);
      const original = await fs.readFile(file, "utf8");
      const stored = migrateNoteFile(JSON.parse(original), {
        id: note.id,
        now: Date.now(),
        preserveTags,
      });
      const current = JSON.stringify(stored.note.properties);
      // A file in an older format is rewritten as version 2 even when its properties stay.
      if (current === JSON.stringify(note.properties) && !stored.migrated)
        continue;
      if (current !== JSON.stringify(note.previousProperties))
        throw new Error(
          "Properties changed during migration. Reopen the library.",
        );
      const copy = path.join(backup, relative);
      await fs.mkdir(path.dirname(copy), { recursive: true, mode: 0o700 });
      await writeAtomic(copy, original);
      changes.push({ id: note.id, file, copy, properties: note.properties });
    }
    // Back up every affected file before replacing the first.
    if (raw !== null) {
      await fs.mkdir(backup, { recursive: true, mode: 0o700 });
      await writeAtomic(path.join(backup, propertiesFileName), raw);
    }
    for (const { id, file, copy, properties } of changes) {
      const original = await fs.readFile(copy, "utf8");
      if (original !== (await fs.readFile(file, "utf8")))
        throw new Error("A note changed during migration. Reopen the library.");
      const { note } = migrateNoteFile(JSON.parse(original), {
        id,
        now: Date.now(),
        preserveTags,
      });
      // An interactive note's source and assets live in other files; node.json holds `meta` only.
      const fields =
        note.properties.kind === "interactive"
          ? { meta: note.data.meta ?? {} }
          : note.data;
      await writeJson(file, noteToFile({ ...fields, id: note.id, properties }));
    }
    // Record completion only after all note writes succeed so a retry can finish partial work.
    await savePropertyConfig(config);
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

  return {
    load,
    migrateNotes,
    save,
    saveChanges,
    assetPath,
    writeAsset,
    removeAsset,
    writeSharedAsset,
    sharedAssetPath,
    loadSpaces,
    saveSpaces,
    loadPropertyConfig,
    savePropertyConfig,
    migrateProperties,
    loadPreferencesSync,
    savePreferences,
    // For sync extensions working on the library's files (Git):
    repository,
    directory,
    assetsDir,
    fileOf,
    idOf,
    initialize,
    pruneAssets,
    referencedAssets,
  } satisfies NotesLibrary;
}
