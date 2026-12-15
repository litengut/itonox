import { isRecord } from "@itonox/core/guards";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import type { OneNoteLink } from "./oneNoteLink";
import { prop, withProp, type PropertyValues } from "@itonox/core/properties";

/** One step of an agent turn (tool call, reasoning, plan…), saved with chat messages. */
export type AgentStep = {
  id: string;
  kind: "tool" | "reasoning" | "plan" | "command" | "error";
  label: string;
  detail?: string;
  status: "running" | "done" | "failed";
  items?: { text: string; completed: boolean }[];
};

export type ChatMessage = {
  /** "Codex" is the assistant role kept from saved conversations. */
  role: "You" | "Codex" | "Status";
  text: string;
  createdAt?: number;
  elapsedMs?: number;
  /** Legacy step labels from before streamed steps. */
  actions?: string[];
  steps?: AgentStep[];
  tokens?: number;
  attachmentNames?: string[];
};

/** Capabilities an interactive note declares in its `node.json`. */
export type InteractivePermission = "notes:write";
export const interactivePermissions: readonly InteractivePermission[] = [
  "notes:write",
];

/** A prop of a component, for autocomplete and docs. */
export type ComponentProp = {
  name: string;
  /** A hint: "number", "string", "boolean"... */
  type?: string;
  description?: string;
  /** Example or default value, as source text (inserted by autocomplete). */
  default?: string;
};

/** The valid props of untrusted JSON (`node.json`), in order. */
export function parseComponentProps(value: unknown): ComponentProp[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): ComponentProp[] => {
    if (!isRecord(item)) return [];
    const prop = item;
    if (typeof prop.name !== "string" || !/^[A-Za-z_$][\w$]*$/.test(prop.name))
      return [];
    return [
      {
        name: prop.name,
        ...(typeof prop.type === "string" && { type: prop.type }),
        ...(typeof prop.description === "string" && {
          description: prop.description,
        }),
        ...(typeof prop.default === "string" && { default: prop.default }),
      },
    ];
  });
}

/** `node.json` settings of an interactive note, besides the note fields. */
export type InteractiveMeta = {
  /** One sentence about what the component does. */
  description?: string;
  /**
   * Marks the note as a library component: its title is the component name
   * and `<Name />` in blocks and interactive notes renders its source.
   * Holds the component's props.
   */
  component?: { props?: ComponentProp[] };
  /** Reading notes is always allowed; changing them needs `notes:write`. */
  permissions?: InteractivePermission[];
};

/**
 * An interactive note: a Solid component (`index.jsx`) rendered in the note
 * view, stored as a folder with `node.json`, `index.jsx` and `assets/`.
 */
export type InteractiveNote = {
  source: string;
  meta: InteractiveMeta;
  /** File names in the folder's `assets/` directory (read from disk). */
  assets?: string[];
  /**
   * Legacy `state.json` values, read once so they can move into properties
   * (see `migrateSyncedState`); only values that could not move stay.
   */
  state?: Record<string, unknown>;
};

export type NoteKind = "canvas" | "markdown" | "interactive";
export const noteKinds: readonly NoteKind[] = [
  "canvas",
  "markdown",
  "interactive",
];

export type Note = {
  id: string;
  title: string;
  kind: NoteKind;
  updated: number;
  creationDate?: string;
  markdown: string;
  /** Plain tags live in `properties.tags`; read them with `readTags`. */
  properties?: PropertyValues;
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
  oneNote?: OneNoteLink;
  /**
   * Set on a conflict copy: the note `of` it was split from when `source` (a
   * sync like "git" or "onenote") found both changed, at time `at`. The
   * banner above both notes resolves it.
   */
  conflict?: { of: string; source: string; at: number; summary?: string };
  /** Only on interactive notes. */
  interactive?: InteractiveNote;
  /**
   * Legacy synced state of the note's `solid` blocks, by block id. Read once
   * so it can move into properties; only values that could not move stay.
   */
  blocks?: Record<string, Record<string, unknown>>;
};

export type Conversation = {
  threadId?: string;
  messages: ChatMessage[];
  /** IDs of notes the chat touched: open when prompted, or used by a tool. */
  notes?: string[];
};

/** The Claude chat shown when no note is open; it works across the library. */
export const libraryChatId = "itonox:library-chat";

export const activityTabId = "itonox:ai-activity";
export const activityTab: Note = {
  id: activityTabId,
  title: "AI activity",
  kind: "markdown",
  updated: 0,
  markdown: "",
  elements: [],
  files: {},
};

/** Full-screen Claude: the library chat, shown as a tab. */
export const claudeTabId = "itonox:claude";
export const claudeTab: Note = {
  ...activityTab,
  id: claudeTabId,
  title: "Claude",
};

/** Tabs that show an app page instead of a note. */
export const isPageTab = (id: string | null | undefined) =>
  id === activityTabId || id === claudeTabId;

/** The component a new interactive note starts with. */
export const interactiveStarter = `export default function Component() {
  const [count, setCount] = createSignal(0);
  return (
    <div class="flex flex-col items-start gap-3 p-6">
      <p class="text-sm text-fg-muted">
        Ask the assistant to turn this note into a view, a tool, or a simulation.
      </p>
      <Kit.Button variant="secondary" onClick={() => setCount(count() + 1)}>
        Clicked {count()} times
      </Kit.Button>
    </div>
  );
}
`;

export const untitledTitles: Record<NoteKind, string> = {
  canvas: "Untitled canvas",
  markdown: "Untitled note",
  interactive: "Untitled interactive note",
};

export const noteKindLabels: Record<NoteKind, string> = {
  canvas: "Canvas",
  markdown: "Markdown",
  interactive: "Interactive",
};

export function newNote(kind: NoteKind, title: string): Note {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title,
    kind,
    updated: now,
    creationDate: noteDateKey(now),
    markdown: "",
    elements: [],
    files: {},
    ...(kind === "interactive" && {
      interactive: { source: interactiveStarter, meta: {} },
    }),
  };
}

/** The interactive note's component source, or "" for other kinds. */
export function interactiveSource(note: Note) {
  return note.kind === "interactive" ? note.interactive?.source ?? "" : "";
}

export function elementText(element: ExcalidrawElement) {
  const data = element.customData;
  return [
    "originalText" in element ? element.rawText || element.originalText : "",
    element.link,
    data?.pdfName,
    data?.pdfText,
    data?.pdfPage ? `page ${data.pdfPage}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function preview(note: Note) {
  if (note.kind === "interactive")
    return note.interactive?.meta.description?.trim() ?? "";
  const source =
    note.kind === "markdown"
      ? note.markdown
      : note.elements
          .filter((e) => !e.isDeleted)
          .map(elementText)
          .join("\n");
  return source
    .replace(/[#*_~`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function elementSearchText(element: ExcalidrawElement) {
  return [element.type, element.subtype, elementText(element)]
    .filter(Boolean)
    .join(" ");
}

export function noteSource(note: Note) {
  if (note.kind === "interactive")
    return [note.interactive?.meta.description, interactiveSource(note)]
      .filter(Boolean)
      .join("\n");
  return note.kind === "markdown"
    ? note.markdown
    : note.elements
        .filter((e) => !e.isDeleted)
        .map(elementSearchText)
        .join("\n");
}

export function noteFingerprint(title: string, body: string) {
  let hash = 2166136261;
  for (const character of title + "\n" + body)
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return String(hash);
}

export function indexInput(note: Note) {
  const body = noteSource(note);
  return {
    id: note.id,
    kind: note.kind,
    fingerprint: noteFingerprint(note.title, body),
    title: note.title,
    body: body.slice(0, 18000),
  };
}

/** True for placeholder titles that AI may replace. */
export function isUntitled(title: string) {
  return (
    !title.trim() ||
    /^untitled( (canvas|note|interactive note))?( \d+)?$/i.test(title.trim())
  );
}

export function cleanTitle(value: string) {
  return value
    .replace(/^["'“”\s#]+|["'“”.\s]+$/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

/**
 * What the AI indexer writes: `summary`, `description` and `terms` are ordinary
 * text properties the user may edit. Two hidden keys track freshness and the
 * tags the indexer already suggested (so removed ones stay removed).
 */
export const aiFingerprintKey = "ai-fingerprint";
export const aiSuggestedKey = "ai-suggested";
export const aiPropertyKeys = [
  "summary",
  "description",
  "terms",
  aiFingerprintKey,
  aiSuggestedKey,
];

/**
 * Properties holding `useSyncedState` values have IDs starting with this
 * prefix (see `@itonox/interactive/syncedState`). They are widget state, not
 * note content: templates don't copy them.
 */
export const statePropertyPrefix = "state/";
export const isStatePropertyId = (id: string) => id.startsWith(statePropertyPrefix);

function textProperty(note: Note, key: string) {
  const value = note.properties?.[key];
  return typeof value === "string" ? value : undefined;
}

export function noteSummary(note: Note) {
  return textProperty(note, "summary");
}

export function noteDescription(note: Note) {
  return textProperty(note, "description") || noteSummary(note) || undefined;
}

export function needsIndex(note: Note) {
  const input = indexInput(note);
  const fingerprint = textProperty(note, aiFingerprintKey);
  if (!input.body.trim() && fingerprint === undefined) return false;
  return fingerprint !== input.fingerprint;
}

/** Whether the AI index of a note is current, outdated or missing. */
export function indexStatus(note: Note) {
  const indexed = textProperty(note, aiFingerprintKey) !== undefined;
  if (needsIndex(note)) return indexed ? "stale" : "pending";
  return indexed ? "indexed" : undefined;
}

function suggestedTags(note: Note) {
  const value = note.properties?.[aiSuggestedKey];
  return Array.isArray(value) ? value.map(String) : [];
}

/**
 * Merge AI-suggested tags, skipping ones the user already removed. Callers
 * drop tags extensions manage (sync tags) first.
 */
export function mergeAITags(note: Note, suggested: string[]) {
  const previous = new Set(suggestedTags(note));
  const current = readTags(note);
  const have = new Set(current.map((tag) => tag.toLowerCase()));
  const added = parseTags(suggested.join(","))
    .filter((tag) => tag.length <= 40)
    .filter((tag) => !previous.has(tag) && !have.has(tag))
    .slice(0, 4);
  return added.length ? [...current, ...added] : current;
}

/** Write an index result into a note's properties; empty text clears a property. */
export function withAIIndex(
  note: Note,
  result: { summary: string; description: string; terms: string },
  suggested: string[],
) {
  const values: Record<string, string | string[]> = {
    summary: result.summary.trim(),
    description: result.description.trim(),
    terms: result.terms.trim(),
    [aiFingerprintKey]: indexInput(note).fingerprint,
    [aiSuggestedKey]: [...new Set([...suggestedTags(note), ...suggested])],
  };
  const properties = { ...note.properties };
  for (const [key, value] of Object.entries(values)) {
    if (value.length) properties[key] = value;
    else delete properties[key];
  }
  return { ...note, properties };
}

export function parseTags(value: string) {
  return [
    ...new Set(
      value
        .split(",")
        .map((tag) =>
          tag
            .trim()
            .replace(/^#+/, "")
            .trim()
            .toLowerCase()
            .replace(/\s*\/\s*/g, "/")
            .replace(/\s+/g, "-"),
        )
        .filter(Boolean),
    ),
  ];
}

export function noteDateKey(timestamp: number) {
  const date = new Date(timestamp);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function noteCreationDate(note: Note) {
  return note.creationDate ?? noteDateKey(note.updated);
}

/** A note's tags (the `tags` property), without anything that is not text. */
export function readTags(note: Pick<Note, "properties">): string[] {
  const tags = prop(note, "tags");
  return Array.isArray(tags)
    ? tags.filter((tag): tag is string => typeof tag === "string")
    : [];
}

/** Whether a note's tags include `tag`, ignoring case. */
export function hasTag(note: Pick<Note, "properties"> | undefined, tag: string) {
  const key = tag.toLowerCase();
  return !!note && readTags(note).some((item) => item.toLowerCase() === key);
}

export function withTags<N extends Pick<Note, "properties">>(
  note: N,
  tags: readonly string[],
): N {
  if (!tags.length && !note.properties?.tags) return note;
  return withProp(note, "tags", tags.length ? [...tags] : undefined);
}

export function tagSearchName(tag: string) {
  return (tag.slice(tag.lastIndexOf("/") + 1) || tag).toLowerCase();
}

/** A canvas with at least one visible element. */
export function hasDrawing(note: Note) {
  return note.kind === "canvas" && note.elements.some((element) => !element.isDeleted);
}
