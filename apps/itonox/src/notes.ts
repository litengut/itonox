import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";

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

function source(note: Note) {
  return note.kind === "markdown"
    ? note.markdown
    : note.elements
        .filter((e) => !e.isDeleted)
        .map((e) =>
          [e.type, e.subtype, elementText(e)].filter(Boolean).join(" "),
        )
        .join("\n");
}

export function indexInput(note: Note) {
  const body = source(note);
  let hash = 2166136261;
  for (const character of note.title + "\n" + body)
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return {
    id: note.id,
    fingerprint: String(hash),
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

export function searchNotes(notes: Note[], query: string) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return notes
    .flatMap((note) => {
      if (!words.length) return [{ note, match: undefined, score: 0 }];
      const tags = note.tags ?? [];
      const date = noteCreationDate(note);
      const title = note.title.toLowerCase();
      const body = source(note).toLowerCase();
      const ai =
        note.ai?.fingerprint === indexInput(note).fingerprint
          ? note.ai.terms.toLowerCase()
          : "";
      if (
        !words.every((word) => {
          if (word.startsWith("#")) {
            const name = word.slice(1);
            return tags.some(
              (tag) => tag.toLowerCase() === name || tagSearchName(tag) === name,
            );
          }
          if (word.startsWith("date:")) return date === word.slice(5);
          return (
            tags.some((tag) => tag.includes(word)) ||
            title.includes(word) ||
            body.includes(word) ||
            ai.includes(word)
          );
        })
      )
        return [];
      const match = note.elements.find(
        (e) =>
          !e.isDeleted &&
          words.some((word) =>
            (e.type + " " + elementText(e)).toLowerCase().includes(word),
          ),
      );
      return [
        {
          note,
          match,
          score: words.reduce(
            (score, word) =>
              score + (title.includes(word) ? 4 : body.includes(word) ? 2 : 1),
            0,
          ),
        },
      ];
    })
    .sort((a, b) => b.score - a.score || b.note.updated - a.note.updated);
}
