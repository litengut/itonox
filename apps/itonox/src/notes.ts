import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import type { OneNoteLink } from "../onenote/types";

import { indexSearchText, scoreSearchTerm, searchTerms } from "./fuzzySearch";
import { propertyDefinitions } from "./properties/model";
import {
  matchPropertyTerm,
  parsePropertyTerm,
  type PropertyTerm,
} from "./properties/query";
import type { PropertyDefinition, PropertyValues } from "./properties/types";
import { isTimeTag, timeBuckets, timeTags } from "./timeTags";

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
export const noteKinds: readonly NoteKind[] = ["canvas", "markdown", "interactive"];

export type Note = {
  id: string;
  title: string;
  kind: NoteKind;
  updated: number;
  creationDate?: string;
  markdown: string;
  properties?: PropertyValues;
  // Compatibility projection for tag queries and older integrations.
  tags?: string[];
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
  conversation?: Conversation;
  ai?: NoteAI;
  oneNote?: OneNoteLink;
  /** Only on interactive notes. */
  interactive?: InteractiveNote;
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

function elementSearchText(element: ExcalidrawElement) {
  return [element.type, element.subtype, elementText(element)]
    .filter(Boolean)
    .join(" ");
}

function source(note: Note) {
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

function fingerprint(title: string, body: string) {
  let hash = 2166136261;
  for (const character of title + "\n" + body)
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return String(hash);
}

export function indexInput(note: Note) {
  const body = source(note);
  return {
    id: note.id,
    kind: note.kind,
    fingerprint: fingerprint(note.title, body),
    title: note.title,
    body: body.slice(0, 18000),
  };
}

/** True for placeholder titles that AI may replace. */
export function isUntitled(title: string) {
  return !title.trim() || /^untitled( (canvas|note|interactive note))?( \d+)?$/i.test(title.trim());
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

/** Merge AI-suggested tags, skipping ones the user already removed. */
export function mergeAITags(note: Note, suggested: string[]) {
  const previous = new Set(note.ai?.tags ?? []);
  const current = note.tags ?? [];
  const have = new Set(current.map((tag) => tag.toLowerCase()));
  const added = parseTags(suggested.join(","))
    .filter(
      (tag) =>
        tag !== "onenote" && !tag.startsWith("onenote/") && tag.length <= 40,
    )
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

function indexNote(note: Note) {
  const body = source(note);
  const ai = note.ai;
  return {
    title: indexSearchText(note.title),
    body: indexSearchText(body),
    tags: indexSearchText((note.tags ?? []).join("\n")),
    ai: indexSearchText(
      ai && ai.fingerprint === fingerprint(note.title, body)
        ? [ai.description, ai.terms, ai.summary].filter(Boolean).join("\n")
        : "",
    ),
  };
}

const noteIndexes = new WeakMap<Note, ReturnType<typeof indexNote>>();
const elementIndexes = new WeakMap<
  ExcalidrawElement,
  ReturnType<typeof indexSearchText>
>();

// Whole quoted terms, terms ending in a quoted value (`status:"in progress"`),
// then plain words.
const searchTokenPattern =
  /"(?:[^"\\]|\\.)*"|[^\s"]+(?:"(?:[^"\\]|\\.)*")?|"/g;

function unquoteTerm(term: string) {
  const parts = /^([^"]*)("(?:[^"\\]|\\.)*")$/.exec(term);
  if (!parts) return term;
  try {
    return parts[1]! + JSON.parse(parts[2]!);
  } catch {
    return term.replace(/"/g, "");
  }
}

export function searchNotes(
  notes: Note[],
  query: string,
  definitions?: readonly PropertyDefinition[],
) {
  const tags: string[] = [];
  const dates: string[] = [];
  const times: string[] = [];
  const properties: { term: PropertyTerm; tag: string }[] = [];
  const words: string[] = [];
  // `date:` is the older name of the `created:` filter.
  const datePrefix = /^(?:created|date):/;
  const plainDate = /^(?:date:.*|created:\d{4}-\d{2}-\d{2})$/;
  let defs = definitions;
  for (const raw of query.match(searchTokenPattern) ?? []) {
    const term = unquoteTerm(raw);
    const lower = term.toLowerCase();
    if (lower.startsWith("#")) tags.push(lower.slice(1));
    else if (plainDate.test(lower)) dates.push(lower.replace(datePrefix, ""));
    else if (
      isTimeTag(lower) &&
      (timeBuckets as readonly string[]).includes(lower.replace(/^\w+:/, ""))
    )
      times.push(lower);
    else {
      const property = term.includes(":")
        ? parsePropertyTerm(term, (defs ??= propertyDefinitions()))
        : null;
      if (property) properties.push({ term: property, tag: lower });
      else words.push(term);
    }
  }
  const terms = searchTerms(words.join(" "));
  const now = Date.now();

  return notes
    .flatMap((note) => {
      if (
        !dates.every((date) => noteCreationDate(note) === date) ||
        (times.length > 0 &&
          !times.every((time) => timeTags(note, now).includes(time))) ||
        !tags.every((name) =>
          note.tags?.some(
            (tag) => tag.toLowerCase() === name || tagSearchName(tag) === name,
          ),
        ) ||
        !properties.every(
          ({ term, tag }) =>
            note.tags?.some((own) => own.toLowerCase() === tag) ||
            matchPropertyTerm(term, note, undefined, now),
        )
      )
        return [];
      if (!terms.length) return [{ note, match: undefined, score: 0 }];

      let index = noteIndexes.get(note);
      if (!index) {
        index = indexNote(note);
        noteIndexes.set(note, index);
      }

      let score = 0;
      for (const term of terms) {
        const titleScore = scoreSearchTerm(index.title, term);
        const termScore =
          titleScore === 4
            ? 44
            : Math.max(
                titleScore ? titleScore * 10 + 4 : 0,
                scoreSearchTerm(index.tags, term) * 10,
                scoreSearchTerm(index.body, term) * 10,
                scoreSearchTerm(index.ai, term) * 8,
              );
        if (!termScore) return [];
        score += termScore;
      }

      let match: ExcalidrawElement | undefined;
      let bestElementScore = 0;
      for (const element of note.elements) {
        if (element.isDeleted || note.kind !== "canvas") continue;
        let elementIndex = elementIndexes.get(element);
        if (!elementIndex) {
          elementIndex = indexSearchText(elementSearchText(element));
          elementIndexes.set(element, elementIndex);
        }
        const elementScore = terms.reduce(
          (sum, term) => sum + scoreSearchTerm(elementIndex, term),
          0,
        );
        if (elementScore > bestElementScore) {
          match = element;
          bestElementScore = elementScore;
        }
      }
      return [{ note, match, score }];
    })
    .sort((a, b) => b.score - a.score || b.note.updated - a.note.updated);
}
