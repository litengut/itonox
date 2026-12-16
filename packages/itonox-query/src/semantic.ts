import type { ExcalidrawElement } from "@excalidraw/element/types";
import { elementSearchText } from "@itonox/canvas/data";
import { isKind, noteText, noteTitle, type Note } from "@itonox/core/notes";
import { readTags } from "./tags";

export type SemanticHit = {
  noteId: string;
  score: number;
  kind: "text" | "image";
  elementId?: string;
};

export type SemanticPlanEntry = {
  id: string;
  keys: string[];
};

export type SemanticEmbedItem = {
  noteId: string;
  key: string;
  elementId?: string;
  input: string | { image: string };
};

export type SemanticStatus = {
  model: string;
  ready: boolean;
  notes: number;
  chunks: number;
  error?: string;
};

export type SemanticDownloadProgress = {
  label: string;
  done: number;
  total: number;
};

export type SemanticSearchOptions = {
  limit?: number;
  /** Restrict semantic retrieval to notes that passed structured filters before selecting top matches. */
  eligibleIds?: readonly string[];
};

export type SemanticPlanResult = {
  missing: SemanticPlanEntry[];
  /** True when the index pruned deleted notes or stale chunks. */
  changed: boolean;
};

export interface SemanticBridge {
  status: () => Promise<SemanticStatus>;
  plan: (entries: SemanticPlanEntry[]) => Promise<SemanticPlanResult>;
  embed: (items: SemanticEmbedItem[]) => Promise<void>;
  search: (query: string, options?: SemanticSearchOptions) => Promise<SemanticHit[]>;
  pull: () => Promise<void>;
  onPullProgress: (listener: (progress: SemanticDownloadProgress) => void) => () => void;
  clear: () => Promise<void>;
}

/**
 * What the semantic index embeds for a note. Each chunk has a key that
 * changes when its content does, so only edited parts are embedded again.
 */
export type SemanticChunk =
  | { key: string; elementId?: string; text: string }
  | { key: string; elementId: string; fileId: string }
  | { key: string; ink: true };

const chunkSize = 900;
const maxBodyChunks = 40;
const maxImages = 24;
/** ~15 KB: icons and tiny crops say little and cost a full image embed. */
const minImageDataUrl = 20_000;
const minInkStrokes = 3;

/** Fast FNV-1a 64-bit-ish hex hash for incremental chunk keying. */
export function chunkHash(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

const asDocument = (title: string, text: string) =>
  `title: ${title.trim() || "none"} | text: ${text}`;

/** Split text into pieces of at most `size`, preferring line or word breaks. */
export function splitText(text: string, size = chunkSize): string[] {
  const pieces: string[] = [];
  let rest = text.trim();
  while (rest.length > size) {
    let cut = rest.lastIndexOf("\n", size);
    if (cut < size / 2) cut = rest.lastIndexOf(" ", size);
    if (cut < size / 2) cut = size;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) pieces.push(rest);
  return pieces;
}

/** Canvas text in reading order, grouped into chunk-sized runs. */
function canvasRuns(elements: readonly ExcalidrawElement[]) {
  const texts = elements
    .map((element) => ({ element, text: elementSearchText(element).trim() }))
    .filter(({ text }) => text)
    .sort(
      (a, b) =>
        Math.round(a.element.y / 40) - Math.round(b.element.y / 40) ||
        a.element.x - b.element.x,
    );
  const runs: { elementId: string; text: string }[] = [];
  let current: { elementId: string; text: string } | undefined;
  for (const { element, text } of texts) {
    for (const piece of splitText(text)) {
      if (current && current.text.length + piece.length + 1 <= chunkSize) {
        current.text += "\n" + piece;
        continue;
      }
      current = { elementId: element.id, text: piece };
      runs.push(current);
    }
  }
  return runs;
}

export function semanticChunks(note: Note): SemanticChunk[] {
  const chunks: SemanticChunk[] = [];
  const title = noteTitle(note);
  const tags = readTags(note).filter(
    (tag) => !tag.toLowerCase().startsWith("onenote"),
  );
  const props = note.properties as Record<string, unknown>;
  const head = [props.description, props.summary, tags.join(", ")]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .join("\n");
  const headText = asDocument(title, head || title);
  chunks.push({ key: "h:" + chunkHash(headText), text: headText });

  if (!isKind(note, "canvas")) {
    const body = noteText(note);
    for (const piece of splitText(body).slice(0, maxBodyChunks)) {
      const text = asDocument(title, piece);
      chunks.push({ key: "t:" + chunkHash(text), text });
    }
    return chunks;
  }

  const elements = note.elements.filter((element) => !element.isDeleted);
  for (const run of canvasRuns(elements).slice(0, maxBodyChunks)) {
    const text = asDocument(title, run.text);
    chunks.push({
      key: "t:" + chunkHash(run.elementId + "\n" + text),
      elementId: run.elementId,
      text,
    });
  }

  const seen = new Set<string>();
  for (const element of elements) {
    if (seen.size >= maxImages) break;
    if (element.type !== "image" || !element.fileId) continue;
    // PDF pages already have their extracted text.
    if (element.customData?.pdfText) continue;
    const file = note.files?.[element.fileId];
    if (
      !file ||
      seen.has(element.fileId) ||
      !/^data:image\/(png|jpeg|webp|gif)/.test(file.dataURL) ||
      file.dataURL.length < minImageDataUrl
    )
      continue;
    seen.add(element.fileId);
    chunks.push({
      key: "f:" + element.fileId,
      elementId: element.id,
      fileId: element.fileId,
    });
  }

  const strokes = elements.filter((element) => element.type === "freedraw");
  if (strokes.length >= minInkStrokes) {
    const drawing = elements
      .filter((element) => element.type !== "image")
      .map((element) => `${element.id}:${element.version}`)
      .join(",");
    chunks.push({ key: "k:" + chunkHash(drawing), ink: true });
  }
  return chunks;
}

// ------------------------------------------------------------------- ranking

/** Below this, a match is noise for EmbeddingGemma 2 on notes like these. */
export const semanticFloor = 0.6;
/** Hits further than this below the best one are dropped. */
const semanticWindow = 0.12;
const maxSemanticResults = 30;
/** A fuzzy-search term's best score: an exact title word. */
const fullTermScore = 44;

export type RankedNote = {
  note: Note;
  match?: ExcalidrawElement;
  score: number;
  /** Whether the match came from lexical, semantic, or both. */
  source?: "lexical" | "semantic" | "both";
};

/** The hits worth showing: near the best one and above the noise floor. */
export function relevantHits(hits: readonly SemanticHit[]): SemanticHit[] {
  const sorted = [...hits].sort((a, b) => b.score - a.score);
  const top = sorted[0]?.score ?? 0;
  const cutoff = Math.max(semanticFloor, top - semanticWindow);
  return sorted
    .filter((hit) => hit.score >= cutoff)
    .slice(0, maxSemanticResults);
}

function elementById(note: Note, id: string | undefined) {
  if (!id || !isKind(note, "canvas")) return undefined;
  return note.elements.find((element) => element.id === id && !element.isDeleted);
}

/**
 * Blend lexical search results with semantic hits for the same eligible note set.
 *
 * `eligibleNotes` must already have passed the query's structured filters, so
 * semantic-only hits never leak notes outside the filter.
 */
export function mergeSemantic(
  lexical: readonly RankedNote[],
  hits: readonly SemanticHit[],
  eligibleNotes: readonly Note[],
  textTerms: readonly string[],
): RankedNote[] {
  if (!textTerms.length) return [...lexical];
  const byId = new Map(eligibleNotes.map((note) => [note.id, note]));
  // Filter hits to eligible notes BEFORE computing top/window cutoffs.
  const eligibleHits = hits.filter((hit) => byId.has(hit.noteId));
  const relevant = relevantHits(eligibleHits);
  if (!relevant.length) return [...lexical];

  const top = relevant[0]!.score;
  const bottom = Math.min(top - 0.01, Math.max(semanticFloor, top - semanticWindow));
  const semantic = new Map(
    relevant.map((hit) => [
      hit.noteId,
      { hit, weight: 0.5 + (0.5 * (hit.score - bottom)) / Math.max(1e-6, top - bottom) },
    ]),
  );
  const maxLexical = fullTermScore * textTerms.length;
  const results = new Map<string, RankedNote>();

  const blend = (lexicalWeight: number, semanticWeight: number) =>
    Math.max(lexicalWeight, 0.85 * semanticWeight) +
    0.15 * Math.min(lexicalWeight, semanticWeight);

  for (const result of lexical) {
    const lexicalWeight = Math.min(1, result.score / maxLexical);
    const found = semantic.get(result.note.id);
    results.set(result.note.id, {
      note: result.note,
      match: result.match ?? elementById(result.note, found?.hit.elementId),
      score: blend(lexicalWeight, found?.weight ?? 0),
      source: found ? "both" : "lexical",
    });
  }
  for (const [noteId, { hit, weight }] of semantic) {
    if (results.has(noteId)) continue;
    const note = byId.get(noteId);
    if (!note) continue;
    results.set(noteId, {
      note,
      match: elementById(note, hit.elementId),
      score: blend(0, weight),
      source: "semantic",
    });
  }
  return [...results.values()];
}
