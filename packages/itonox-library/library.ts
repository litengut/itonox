import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type {
  NoteChanges,
  Preferences,
  PropertyMigration,
  PropertyConfig,
} from "./types";
import {
  interactivePermissions,
  noteDateKey,
  parseComponentProps,
  type InteractiveMeta,
  type Note,
} from "@itonox/notes";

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
/** Whether a repository path is a note's JSON file (not settings or assets). */
export const isNoteFile = (file: string) =>
  /^notes\/[^/]+\.json$/.test(file) &&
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
 * Files a synced branch may contain: note JSON files, shared assets, and
 * interactive note folders with their source, settings, state, and assets.
 */
export const syncedFilePattern =
  /^notes\/(?:[\w.!'()%~-]+\.json|assets\/[0-9a-f]{64}\.[a-z0-9]{1,8}|components\/[A-Z][A-Za-z0-9]{0,63}\/(?:index\.jsx|component\.json)|(?!\.\.?\/)[\w.!'()%~-]+\/(?:index\.jsx|node\.json|state\.json|assets\/[\w][\w .()-]*))$/;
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

export function validateNote(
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
  const rawPermissions = Array.isArray(meta.permissions)
    ? meta.permissions
    : [];
  const permissions = interactivePermissions.filter((item) =>
    rawPermissions.includes(item),
  );
  const component =
    meta.component && typeof meta.component === "object"
      ? parseComponentProps((meta.component as { props?: unknown }).props)
      : undefined;
  return {
    ...(typeof meta.description === "string" && {
      description: meta.description,
    }),
    ...(permissions.length && { permissions }),
    ...(component && { component: component.length ? { props: component } : {} }),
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
  /** Data URLs of assets already read or written, by asset name. */
  const assetCache = new Map<string, string>();
  const spacesFile = path.join(directory, spacesFileName);
  const propertiesFile = path.join(directory, propertiesFileName);
  const tagsFile = path.join(directory, tagsFileName);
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
    return [
      ...notes.filter((note): note is Note => note !== null),
      ...(await migrateComponents(notes)),
    ];
  }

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
      if (source !== null && !existing.some((note) => note?.id === id)) {
        const legacy = parseJson(json ?? "") ?? {};
        const props = parseComponentProps(legacy.props);
        const updated =
          Number.isFinite(legacy.updated) && legacy.updated > 0
            ? (legacy.updated as number)
            : Date.now();
        const note: Note = {
          id,
          title: entry.name,
          kind: "interactive",
          updated,
          creationDate: noteDateKey(updated),
          markdown: "",
          elements: [],
          files: {},
          interactive: {
            source,
            meta: {
              ...(typeof legacy.description === "string" && {
                description: legacy.description,
              }),
              component: props.length ? { props } : {},
            },
          },
        };
        await writeNote(note);
        migrated.push(note);
      }
      await fs.rm(folder, { recursive: true, force: true });
    }
    if (entries.length) await fs.rmdir(componentsDir).catch(() => {});
    return migrated;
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
    if (
      note.kind !== "interactive" &&
      reservedNoteFiles.has(filename(note.id).toLowerCase())
    )
      throw new Error("Reserved note ID.");
    if (note.kind !== "interactive") {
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

  async function saveSpaces(spaces: unknown) {
    await initialize();
    await writeJson(spacesFile, spaces);
  }

  async function loadPropertyConfig() {
    await initialize();
    const raw = await readOptional(propertiesFile);
    if (raw !== null && !Array.isArray(parseJson(raw)?.definitions))
      throw new Error(
        "Cannot read properties.json. Check the file before reopening the library.",
      );
    return raw ?? readOptional(tagsFile);
  }

  async function savePropertyConfig(config: PropertyConfig) {
    await initialize();
    await writeJson(propertiesFile, config);
  }

  async function migrateProperties({ config, notes }: PropertyMigration) {
    await initialize();
    if (!config.definitions || config.version !== 2)
      throw new Error("Missing property definitions.");
    const backup = path.join(userData, "property-backups", randomUUID());
    const changes: {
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
      const stored = JSON.parse(original);
      if (stored.id !== note.id || !note.properties)
        throw new Error("Invalid note migration.");
      const current = JSON.stringify(stored.properties);
      if (!stored.tags && current === JSON.stringify(note.properties)) continue;
      if (
        current !== JSON.stringify(note.previousProperties) ||
        JSON.stringify(stored.tags) !== JSON.stringify(note.tags)
      )
        throw new Error(
          "Properties changed during migration. Reopen the library.",
        );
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
    const upgrading = notes.some(
      (note) => note.previousProperties && !note.tags,
    );
    if (upgrading) await writeJson(propertiesFile, { ...config, version: 1 });
    else await savePropertyConfig(config);
    for (const { file, copy, properties } of changes) {
      const original = await fs.readFile(copy, "utf8");
      if (original !== (await fs.readFile(file, "utf8")))
        throw new Error("A note changed during migration. Reopen the library.");
      const { tags, ai, ...fields } = JSON.parse(original);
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
    // For sync extensions working on the library's files (Git):
    repository,
    directory,
    assetsDir,
    initialize,
    pruneAssets,
    referencedAssets,
  };
}
