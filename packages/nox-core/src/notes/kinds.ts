import { points } from "../extensions/points";
import type {
  EmbedPart,
  Note,
  NoteKind,
  NoteKindSpec,
  NoteOf,
  SearchHit,
  SearchPart,
} from "./types";
import { noteTitle } from "./note";

/** The registered spec of a kind; undefined when its extension is off. */
export function kindSpec(kind: string | undefined): NoteKindSpec | undefined {
  return points.noteKinds.items().find((spec) => spec.kind === kind);
}

/** The spec of a note's kind (reads the `kind` property). */
export function specOf(note: Note): NoteKindSpec | undefined {
  return kindSpec(note.properties.kind as string | undefined);
}

/** Every registered kind id, in registration order. */
export function noteKindIds(): NoteKind[] {
  return points.noteKinds.items().map((spec) => spec.kind);
}

/** "Canvas"; the raw id for a kind nobody registered. */
export function kindLabel(kind: string): string {
  return kindSpec(kind)?.label ?? kind;
}

export function untitledTitle(kind: string): string {
  return kindSpec(kind)?.untitled ?? "Untitled";
}

/**
 * The note as its kind's own type. The registry is the one place that
 * narrows by the `kind` property: `kindSpec(...)` was found for exactly this
 * note, whose data `parse` validated when it was read or created.
 */
function asKind(note: Note): NoteOf<NoteKind> {
  return note as NoteOf<NoteKind>;
}

/** Plain text for search, previews, AI indexing and fingerprints; "" for unknown kinds. */
export function noteText(note: Note): string {
  return specOf(note)?.text(asKind(note)) ?? "";
}

/**
 * True for a note with no content and no title of its own: its kind says the
 * content is empty, and the title is blank or a placeholder. Templates and
 * notes of kinds without `isEmpty` never count.
 */
export function isEmptyNote(note: Note): boolean {
  if (note.properties.template === true) return false;
  const spec = specOf(note);
  if (!spec?.isEmpty?.(asKind(note))) return false;
  const title = noteTitle(note).trim();
  return !title || title === "Untitled" || title === spec.untitled;
}

/** One-line card preview. */
export function notePreview(note: Note): string {
  const spec = specOf(note);
  if (!spec) return "";
  const data = asKind(note);
  const text = spec.preview ? spec.preview(data) : spec.text(data);
  return text
    .replace(/[#*_~`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Finer search hits of a note's kind. */
export function noteSearchHits(note: Note, query: string): SearchHit[] {
  return specOf(note)?.search?.(asKind(note), query) ?? [];
}

/** The note's visible parts for search; empty for kinds that have none. */
export function noteSearchParts(note: Note): SearchPart[] {
  return specOf(note)?.searchParts?.(asKind(note)) ?? [];
}

/** The note's pictures and drawings for the semantic index. */
export function noteEmbedParts(note: Note): EmbedPart[] {
  return specOf(note)?.embedParts?.(asKind(note)) ?? [];
}

/** The kind's copy of the note's data (default structuredClone). */
export function copyNoteData(
  note: Note,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const spec = specOf(note);
  return spec?.copy ? { ...spec.copy(asKind(note)) } : structuredClone(data);
}

/** The title, or the kind's placeholder for an empty one. */
export function noteLabel(note: Note): string {
  return noteTitle(note).trim() || untitledTitle(String(note.properties.kind));
}
