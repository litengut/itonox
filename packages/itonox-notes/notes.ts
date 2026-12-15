import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import type { OneNoteLink } from "./oneNoteLink";
import { readTags } from "@itonox/tags/properties/model";
import type { PropertyValues } from "@itonox/tags/properties/types";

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

export type NoteAI = {
  fingerprint: string;
  terms: string;
  summary?: string;
  description?: string;
  /** Tags the indexer suggested; removed ones are not re-added. */
  tags?: string[];
  indexedAt?: number;
};

/** Capabilities an interactive note declares in its `node.json`. */
export type InteractivePermission = "notes:write";
export const interactivePermissions: readonly InteractivePermission[] = [
  "notes:write",
];

/** `node.json` settings of an interactive note, besides the note fields. */
export type InteractiveMeta = {
  /** One sentence about what the component does. */
  description?: string;
  /** Reading notes is always allowed; changing them needs `notes:write`. */
  permissions?: InteractivePermission[];
};

/**
 * An interactive note: a Solid component (`index.jsx`) rendered in the note
 * view, stored as a folder with `node.json`, `state.json` and `assets/`.
 */
export type InteractiveNote = {
  source: string;
  meta: InteractiveMeta;
  /** File names in the folder's `assets/` directory (read from disk). */
  assets?: string[];
  /** Values the component saved with `itonox.useState` (`state.json`). */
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
  conversation?: Conversation;
  ai?: NoteAI;
  oneNote?: OneNoteLink;
  /** Only on interactive notes. */
  interactive?: InteractiveNote;
  /**
   * Synced state of the note's `solid` blocks (`itonox.useSyncedState`),
   * by block id. Markdown notes only.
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

export function noteSummary(note: Note) {
  return note.ai?.fingerprint === indexInput(note).fingerprint
    ? note.ai.summary
    : undefined;
}

/** AI description; kept while stale so cards do not flicker during edits. */
export function noteDescription(note: Note) {
  return note.ai?.description || note.ai?.summary || undefined;
}

export function needsIndex(note: Note) {
  const input = indexInput(note);
  if (!input.body.trim() && !note.ai) return false;
  return (
    note.ai?.fingerprint !== input.fingerprint ||
    note.ai.description === undefined
  );
}

/**
 * Merge AI-suggested tags, skipping ones the user already removed. Callers
 * drop tags extensions manage (sync tags) first.
 */
export function mergeAITags(note: Note, suggested: string[]) {
  const previous = new Set(note.ai?.tags ?? []);
  const current = readTags(note);
  const have = new Set(current.map((tag) => tag.toLowerCase()));
  const added = parseTags(suggested.join(","))
    .filter((tag) => tag.length <= 40)
    .filter((tag) => !previous.has(tag) && !have.has(tag))
    .slice(0, 4);
  return added.length ? [...current, ...added] : current;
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

export function tagSearchName(tag: string) {
  return (tag.slice(tag.lastIndexOf("/") + 1) || tag).toLowerCase();
}

/** A canvas with at least one visible element. */
export function hasDrawing(note: Note) {
  return note.kind === "canvas" && note.elements.some((element) => !element.isDeleted);
}
