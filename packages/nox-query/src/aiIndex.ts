import { noteText, noteTitle, specOf, type Note } from "@nox/core/notes";
import { parseTags, readTags } from "./tags";

/** A note as sent to the indexer (see `indexInput`). */
export type IndexInput = {
  kind: string;
  id: string;
  fingerprint: string;
  title: string;
  body: string;
};

/** Continues an FNV-1a hash over the code points of `text`. */
function hashCodePoints(hash: number, text: string) {
  for (let index = 0; index < text.length; index++) {
    let code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const low = text.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = (code - 0xd800) * 0x400 + (low - 0xdc00) + 0x10000;
        index++;
      }
    }
    hash = Math.imul(hash ^ code, 16777619);
  }
  return hash;
}

export function noteFingerprint(title: string, body: string) {
  return String(hashCodePoints(hashCodePoints(hashCodePoints(2166136261, title), "\n"), body));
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

// Every edit asks this about every note, and hashing all text is the cost:
// keep the answer for a note's current version. The kind is part of the key
// because the note's text comes from it.
const needsIndexCache = new WeakMap<Note, { spec: unknown; value: boolean }>();

export function needsIndex(note: Note) {
  if (isAIIndexExcluded(note)) return false;
  const spec = specOf(note);
  const cached = needsIndexCache.get(note);
  if (cached && cached.spec === spec) return cached.value;
  const input = indexInput(note);
  const fingerprint = textProperty(note, aiFingerprintKey);
  const value =
    !input.body.trim() && fingerprint === undefined ? false : fingerprint !== input.fingerprint;
  needsIndexCache.set(note, { spec, value });
  return value;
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
