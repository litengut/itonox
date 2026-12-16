import { z } from "zod";
import type { ConflictInfo } from "@itonox/core/notes";
import type { Json } from "@itonox/core/properties/types";

/**
 * The format of a note file (CONCEPT §3 and §8): exactly the in-memory note
 * plus `version: 2`. `id` and `properties` are shared by every kind; every
 * other key is the kind's own data, validated later by the kind's `parse`.
 * Files written before the concept (no `version`) are migrated in memory by
 * `migrateNoteFile`, so the next save writes version 2.
 */

const jsonSchema: z.ZodType<Json> = z.json();
const propertiesSchema = z.record(z.string(), jsonSchema);

export const NoteFileV2 = z
  .object({
    version: z.literal(2),
    id: z.string().min(1),
    properties: propertiesSchema,
  })
  .catchall(jsonSchema);
export type NoteFileV2 = z.infer<typeof NoteFileV2>;

/** A note as the library keeps it: shared fields and the kind's data. */
export type NoteParts = {
  id: string;
  properties: Record<string, Json>;
  data: Record<string, unknown>;
};

/** What a migration threw away; callers log it. */
export type DroppedNoteData = { blocks?: unknown; interactiveState?: unknown };

export type NoteFileMigration = {
  note: NoteParts;
  migrated: boolean;
  dropped: DroppedNoteData;
};

const describe = (error: z.ZodError) => z.prettifyError(error);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Split a v2 file into the note's parts (strips Excalidraw interoperability wrapper fields). */
function fromV2(file: NoteFileV2): NoteParts {
  const { version: _version, id, properties, ...rest } = file;
  if (properties.kind === "canvas") {
    const { type: _type, source: _source, appState: _appState, ...data } = rest;
    return { id, properties, data };
  }
  return { id, properties, data: rest };
}

/** The v2 object to write for a note: `{ version: 2, id, properties, ...data }` (with Excalidraw fields for canvases). */
export function noteToFile(note: {
  id: string;
  properties: Record<string, Json>;
  [key: string]: unknown;
}): NoteFileV2 {
  const { id, properties, ...rest } = note;
  if ("version" in rest) throw new Error(`Note ${id}: "version" is reserved in note data.`);
  const excalidrawEnvelope =
    properties.kind === "canvas"
      ? {
          type: "excalidraw",
          source: "https://excalidraw.com",
          appState: { viewBackgroundColor: "#ffffff" },
        }
      : {};
  // A JSON round trip drops `undefined` fields (Excalidraw leaves some) like writing the file would.
  let plain: unknown;
  try {
    plain = JSON.parse(JSON.stringify({ ...excalidrawEnvelope, ...rest, properties }));
  } catch (error) {
    throw new Error(`Note ${id} cannot be written: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(plain)) throw new Error(`Note ${id} cannot be written.`);
  const parsed = NoteFileV2.safeParse({ ...plain, version: 2, id });
  if (!parsed.success) throw new Error(`Note ${id} cannot be written: ${describe(parsed.error)}`);
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Legacy shapes
// ---------------------------------------------------------------------------

const legacyKinds = ["canvas", "markdown", "interactive"] as const;
const dayKey = /^(\d{4})-(\d{2})-(\d{2})$/;
const componentName = /^[A-Za-z_$][\w$]*$/;
const aiFingerprintKey = "ai-fingerprint";
const aiSuggestedKey = "ai-suggested";
/** Magic tags that became properties. */
export const magicTagsMigration = "magic-tags-to-properties";
const magicTags = new Map([
  ["template", "template"],
  ["view-mode", "read-only"],
]);

const legacyNote = z.looseObject({
  id: z.string().optional(),
  title: z.string().optional().catch(undefined),
  kind: z.string().optional().catch(undefined),
  creationDate: z.string().optional().catch(undefined),
  updated: z.number().finite().optional().catch(undefined),
  properties: z.unknown().optional(),
  tags: z.unknown().optional(),
  markdown: z.unknown().optional(),
  elements: z.unknown().optional(),
  files: z.unknown().optional(),
  interactive: z.unknown().optional(),
  meta: z.unknown().optional(),
  source: z.unknown().optional(),
  assets: z.unknown().optional(),
  oneNote: z.unknown().optional(),
  conflict: z.unknown().optional(),
  blocks: z.unknown().optional(),
  ai: z.unknown().optional(),
});

const legacyAi = z.looseObject({
  fingerprint: z.string(),
  terms: z.string().optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

const conflictSchema = z.object({
  of: z.string().min(1),
  source: z.string().min(1),
  at: z.number().finite(),
  summary: z.string().optional(),
});

/** Epoch ms at local midnight of the day `timestamp` falls on. */
function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Epoch ms at local midnight of a `YYYY-MM-DD` day key. */
function dayStart(key: string | undefined): number | undefined {
  const match = key === undefined ? null : dayKey.exec(key);
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = new Date(year, month - 1, day).getTime();
  return Number.isFinite(time) ? time : undefined;
}

function parseJsonField(label: string, id: string, value: unknown, fallback: Json): Json {
  if (value === undefined || value === null) return fallback;
  const parsed = jsonSchema.safeParse(value);
  if (!parsed.success) throw new Error(`Note ${id}: ${label} is not valid JSON.`);
  return parsed.data;
}

/** The valid props of a component's `node.json` entry. */
export function componentProps(value: unknown): Json[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): Json[] => {
    if (!isRecord(item) || typeof item.name !== "string" || !componentName.test(item.name)) return [];
    const { name, type, description, default: fallback } = item;
    return [
      {
        name,
        ...(typeof type === "string" && { type }),
        ...(typeof description === "string" && { description }),
        ...(typeof fallback === "string" && { default: fallback }),
      },
    ];
  });
}

/** Legacy tags: strings only, no duplicates. */
const tagList = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((tag): tag is string => typeof tag === "string"))]
    : [];

/** Any pre-version note file (or a `node.json` with its source filled in). */
function fromLegacy(raw: unknown, ctx: { id: string; now: number; preserveTags?: boolean }): NoteFileMigration {
  const parsed = legacyNote.safeParse(raw);
  if (!parsed.success) throw new Error(`Note ${ctx.id} is not a valid note file: ${describe(parsed.error)}`);
  const legacy = parsed.data;
  const id = legacy.id ?? ctx.id;
  if (id !== ctx.id) throw new Error(`Note file ${ctx.id} holds note ${id}.`);

  const props = propertiesSchema.safeParse(legacy.properties ?? {});
  if (!props.success) throw new Error(`Note ${id}: invalid properties: ${describe(props.error)}`);
  const properties: Record<string, Json> = { ...props.data };
  const dropped: DroppedNoteData = {};

  // kind
  const interactive = isRecord(legacy.interactive) ? legacy.interactive : undefined;
  const trimmedKind = typeof legacy.kind === "string" ? legacy.kind.trim() : "";
  const kind =
    legacyKinds.find((item) => item === trimmedKind) ??
    (trimmedKind ||
      (interactive || isRecord(legacy.meta) || typeof legacy.source === "string"
        ? "interactive"
        : typeof legacy.markdown === "string" && legacy.elements === undefined
          ? "markdown"
          : "canvas"));

  // Only rewrite recognizable note content. Other JSON files may share this folder.
  if (!legacy.id || !(
    (kind === "canvas" && Array.isArray(legacy.elements)) ||
    (kind === "markdown" && typeof legacy.markdown === "string") ||
    (kind === "interactive" && (interactive || typeof legacy.source === "string" || isRecord(legacy.meta)))
  )) throw new Error(`Note ${id}: missing note id or valid elements, markdown or interactive data.`);

  // shared metadata
  if (legacy.title !== undefined) properties.title = legacy.title;
  properties.kind = kind;
  // No valid creation day: the day of the last update, as the old loader did.
  properties.created =
    dayStart(legacy.creationDate) ??
    (legacy.updated !== undefined ? startOfDay(legacy.updated) : ctx.now);
  properties.modified = legacy.updated ?? ctx.now;

  // tags: top-level (older files) merged into properties.tags; magic tags became properties
  const tags = [...new Set([...tagList(properties.tags), ...tagList(legacy.tags)])];
  const plainTags = tags.filter((tag) => {
    const target = ctx.preserveTags ? undefined : magicTags.get(tag.toLowerCase());
    if (!target) return true;
    properties[target] = true;
    return false;
  });
  if (plainTags.length) properties.tags = plainTags;
  else delete properties.tags;

  // the old `ai` blob
  const ai = legacyAi.safeParse(legacy.ai);
  if (ai.success) {
    const values = {
      summary: ai.data.summary ?? "",
      description: ai.data.description ?? "",
      terms: ai.data.terms ?? "",
    };
    for (const [key, value] of Object.entries(values))
      if (value && properties[key] === undefined) properties[key] = value;
    if (ai.data.description !== undefined) properties[aiFingerprintKey] = ai.data.fingerprint;
    if (ai.data.tags?.length) properties[aiSuggestedKey] = ai.data.tags;
  }

  // sync link and conflict
  let conflict: ConflictInfo | undefined;
  const explicit = conflictSchema.safeParse(legacy.conflict);
  if (explicit.success) conflict = explicit.data;
  if (isRecord(legacy.oneNote)) {
    const { conflictOf, conflictSummary, ...link } = legacy.oneNote;
    properties["onenote:link"] = parseJsonField("oneNote", id, link, null);
    if (!conflict && typeof conflictOf === "string" && conflictOf) {
      const synced = typeof link.lastSyncedAt === "number" ? link.lastSyncedAt : undefined;
      conflict = {
        of: conflictOf,
        source: "onenote",
        at: synced ?? legacy.updated ?? ctx.now,
        ...(typeof conflictSummary === "string" && { summary: conflictSummary }),
      };
    }
  }
  if (conflict) properties.conflict = { ...conflict };

  // kind data
  const data: Record<string, unknown> = {};
  if (kind === "interactive") {
    const meta = isRecord(interactive?.meta) ? interactive.meta : isRecord(legacy.meta) ? legacy.meta : {};
    const source = interactive?.source ?? legacy.source;
    const assets = interactive?.assets ?? legacy.assets;
    data.source = typeof source === "string" ? source : "";
    const component = isRecord(meta.component) ? componentProps(meta.component.props) : undefined;
    data.meta = component ? { component: component.length ? { props: component } : {} } : {};
    if (Array.isArray(assets)) {
      const names = assets.filter((name): name is string => typeof name === "string");
      if (names.length) data.assets = names;
    }
    if (typeof meta.description === "string" && meta.description && properties.description === undefined)
      properties.description = meta.description;
    if (Array.isArray(meta.permissions)) {
      const permissions = meta.permissions.filter((item): item is string => item === "notes:write");
      if (permissions.length) properties["interactive:permissions"] = permissions;
    }
    if (interactive?.state !== undefined) dropped.interactiveState = interactive.state;
  } else {
    if (kind === "markdown" || (typeof legacy.markdown === "string" && legacy.markdown))
      data.text = typeof legacy.markdown === "string" ? legacy.markdown : "";
    if (kind === "canvas" || legacy.elements !== undefined) {
      const elements = parseJsonField("elements", id, legacy.elements, []);
      if (!Array.isArray(elements)) throw new Error(`Note ${id}: elements must be a list.`);
      data.elements = elements;
    }
    if (kind === "canvas" || legacy.files !== undefined) {
      const files = parseJsonField("files", id, legacy.files, {});
      if (!isRecord(files)) throw new Error(`Note ${id}: files must be an object.`);
      data.files = files;
    }
  }
  if (legacy.blocks !== undefined) dropped.blocks = legacy.blocks;

  return { note: { id, properties, data }, migrated: true, dropped };
}

/**
 * Read a note file: version 2 as is, or any older shape migrated (one pure
 * function; the library never writes an old format). Throws on invalid input.
 */
export function migrateNoteFile(
  raw: unknown,
  ctx: { id: string; now: number; preserveTags?: boolean },
): NoteFileMigration {
  if (!isRecord(raw)) throw new Error(`Note file ${ctx.id} is not an object.`);
  // External Excalidraw file dropped into notes/ (has `type: "excalidraw"` & `elements`, no Nox `id`/`properties`).
  if (
    raw.type === "excalidraw" &&
    Array.isArray(raw.elements) &&
    raw.properties === undefined
  ) {
    return fromLegacy(
      {
        ...raw,
        id: ctx.id,
        kind: "canvas",
        title: ctx.id.replace(/\.excalidraw$/i, "").replace(/-/g, " "),
      },
      ctx,
    );
  }
  if (raw.version === undefined) return fromLegacy(raw, ctx);
  if (raw.version !== 2) throw new Error(`Note file ${ctx.id} has an unsupported version ${String(raw.version)}.`);
  const parsed = NoteFileV2.safeParse(raw);
  if (!parsed.success) throw new Error(`Note file ${ctx.id} is invalid: ${describe(parsed.error)}`);
  if (parsed.data.id !== ctx.id) throw new Error(`Note file ${ctx.id} holds note ${parsed.data.id}.`);
  return { note: fromV2(parsed.data), migrated: false, dropped: {} };
}
