import { withProp } from "@itonox/core/properties";
import { aiFingerprintKey, aiSuggestedKey, readTags, withTags, type Note } from "./notes";

/** The AI index as notes stored it before it became properties. */
type LegacyAI = {
  fingerprint: string;
  terms?: string;
  summary?: string;
  description?: string;
  tags?: string[];
};
export type LegacyNote = Note & { ai?: LegacyAI };

/**
 * The one-time move of a note's `ai` blob onto properties (summary, description,
 * terms and the hidden index keys). Notes whose index predates descriptions
 * stay unindexed, so they are indexed again.
 */
export function aiToProperties(note: LegacyNote): LegacyNote {
  if (!note.ai) return note;
  const { ai, ...rest } = note;
  const values: Record<string, string | string[]> = {
    summary: ai.summary ?? "",
    description: ai.description ?? "",
    terms: ai.terms ?? "",
  };
  const properties = { ...rest.properties };
  for (const [key, value] of Object.entries(values))
    if (value && properties[key] === undefined) properties[key] = value;
  if (ai.description !== undefined) properties[aiFingerprintKey] = ai.fingerprint;
  if (ai.tags?.length) properties[aiSuggestedKey] = ai.tags;
  return { ...rest, properties };
}

/**
 * The one-time move of the magic tags `template` and `view-mode` onto the
 * built-in `template` and `read-only` properties.
 */
const tagProperties = new Map([
  ["template", "template"],
  ["view-mode", "read-only"],
]);
export function tagsToProperties<T extends Note>(note: T): T {
  const tags = readTags(note);
  const moved = tags.filter((tag) => tagProperties.has(tag.toLowerCase()));
  if (!moved.length) return note;
  let next: T = note;
  for (const tag of moved) {
    const id = tagProperties.get(tag.toLowerCase());
    if (id) next = withProp(next, id, true);
  }
  return withTags(
    next,
    tags.filter((tag) => !moved.includes(tag)),
  );
}
