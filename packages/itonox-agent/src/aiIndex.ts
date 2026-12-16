import { noteText, noteTitle, type Note } from "@itonox/core/notes";
import { parseTags, readTags } from "@itonox/query/tags";

import type { IndexInput } from "./types";

export function noteFingerprint(title: string, body: string) {
  let hash = 2166136261;
  for (const character of title + "\n" + body)
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return String(hash);
}

export function indexInput(note: Note): IndexInput {
  const body = noteText(note);
  const title = noteTitle(note);
  return {
    id: note.id,
    kind: String(note.properties.kind),
    fingerprint: noteFingerprint(title, body),
    title,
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
export const noAIIndexKey = "no-ai-index";
export const aiPropertyKeys = [
  "summary",
  "description",
  "terms",
  aiFingerprintKey,
  aiSuggestedKey,
  noAIIndexKey,
];

/** True when the note has opted out of AI indexing via `no-ai-index`. */
export function isAIIndexExcluded(note: Note) {
  return note.properties[noAIIndexKey] === true;
}

function textProperty(note: Note, key: string) {
  const value = note.properties[key];
  return typeof value === "string" ? value : undefined;
}

export function noteSummary(note: Note) {
  return textProperty(note, "summary");
}

export function noteDescription(note: Note) {
  return textProperty(note, "description") || noteSummary(note) || undefined;
}

export function needsIndex(note: Note) {
  if (isAIIndexExcluded(note)) return false;
  const input = indexInput(note);
  const fingerprint = textProperty(note, aiFingerprintKey);
  if (!input.body.trim() && fingerprint === undefined) return false;
  return fingerprint !== input.fingerprint;
}

/** Whether the AI index of a note is current, outdated or missing. */
export function indexStatus(note: Note) {
  if (isAIIndexExcluded(note)) return undefined;
  const indexed = textProperty(note, aiFingerprintKey) !== undefined;
  if (needsIndex(note)) return indexed ? "stale" : "pending";
  return indexed ? "indexed" : undefined;
}

export function parseAITags(tags: readonly string[]) {
  return parseTags(tags.join(",").replaceAll("/", ","));
}

function suggestedTags(note: Note) {
  const value = note.properties[aiSuggestedKey];
  return Array.isArray(value) ? value.map(String) : [];
}

/** Only split paths recorded in this note's AI history. Removed suggestions stay history-only. */
export function migrateNestedAITags(note: Note): Note {
  const history = suggestedTags(note);
  const paths = new Set(history.filter((tag) => tag.includes("/")).map((tag) => tag.toLowerCase()));
  if (!paths.size) return note;

  const current = readTags(note);
  const keep = current.filter((tag) => !paths.has(tag.toLowerCase()));
  const properties: Note["properties"] = { ...note.properties, [aiSuggestedKey]: parseAITags(history) };
  if (keep.length !== current.length) {
    const seen = new Set(keep.map((tag) => tag.toLowerCase()));
    properties.tags = current.flatMap((tag) => {
      if (!paths.has(tag.toLowerCase())) return [tag];
      return parseAITags([tag]).filter((part) => {
        if (seen.has(part)) return false;
        seen.add(part);
        return true;
      });
    });
  }
  return { ...note, properties };
}

/**
 * Merge AI-suggested tags, skipping ones the user already removed. Callers
 * drop tags extensions manage (sync tags) first.
 */
export function mergeAITags(note: Note, suggested: string[]) {
  const previous = new Set(suggestedTags(note));
  const current = readTags(note);
  const have = new Set(current.map((tag) => tag.toLowerCase()));
  const added = parseAITags(suggested)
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
): Note {
  const values: Record<string, string | string[]> = {
    summary: result.summary.trim(),
    description: result.description.trim(),
    terms: result.terms.trim(),
    [aiFingerprintKey]: indexInput(note).fingerprint,
    [aiSuggestedKey]: [...new Set([...suggestedTags(note), ...parseAITags(suggested)])],
  };
  const properties = { ...note.properties };
  for (const [key, value] of Object.entries(values)) {
    if (value.length) properties[key] = value;
    else delete properties[key];
  }
  return { ...note, properties };
}
