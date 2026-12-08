import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import type { OneNoteLink } from "../onenote/types";

import { indexSearchText, scoreSearchTerm, searchTerms } from "./fuzzySearch";

export type ChatMessage = {
  role: "You" | "Codex" | "Status";
  text: string;
  createdAt?: number;
  elapsedMs?: number;
  actions?: string[];
  attachmentNames?: string[];
};

export type Note = {
  id: string;
  title: string;
  kind: "canvas" | "markdown";
  updated: number;
  creationDate?: string;
  markdown: string;
  tags?: string[];
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
  conversation?: { threadId?: string; messages: ChatMessage[] };
  ai?: { fingerprint: string; terms: string; summary?: string };
  oneNote?: OneNoteLink;
};

export function newNote(kind: Note["kind"], title: string): Note {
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
  };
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
    fingerprint: fingerprint(note.title, body),
    title: note.title,
    body: body.slice(0, 18000),
  };
}

export function noteSummary(note: Note) {
  return note.ai?.fingerprint === indexInput(note).fingerprint
    ? note.ai.summary
    : undefined;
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
        ? [ai.terms, ai.summary].filter(Boolean).join("\n")
        : "",
    ),
  };
}

const noteIndexes = new WeakMap<Note, ReturnType<typeof indexNote>>();
const elementIndexes = new WeakMap<
  ExcalidrawElement,
  ReturnType<typeof indexSearchText>
>();

export function searchNotes(notes: Note[], query: string) {
  const filters = query.toLowerCase().match(/\S+/g) ?? [];
  const tags = filters
    .filter((term) => term.startsWith("#"))
    .map((term) => term.slice(1));
  const dates = filters
    .filter((term) => term.startsWith("date:"))
    .map((term) => term.slice(5));
  const terms = searchTerms(
    filters
      .filter((term) => !term.startsWith("#") && !term.startsWith("date:"))
      .join(" "),
  );

  return notes
    .flatMap((note) => {
      if (
        !dates.every((date) => noteCreationDate(note) === date) ||
        !tags.every((name) =>
          note.tags?.some(
            (tag) => tag.toLowerCase() === name || tagSearchName(tag) === name,
          ),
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
                scoreSearchTerm(index.ai, term) * 10,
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
