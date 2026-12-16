import type { Note } from "@itonox/core/notes";
import type { PropertyCatalog } from "@itonox/core/properties";
import { runQueryPipeline } from "./pipeline";
import { parseUnifiedQuery } from "./unifiedQuery";

/**
 * Search notes using the unified query parser and pipeline:
 * `#tag` filters by tag, property terms (`priority >= 3`, `created:2026-01-01`,
 * `modified:today`) filter by property, modifiers (`sort:`, `limit:`) control
 * ordering, and remaining words run lexical search.
 */
export function searchNotes(
  notes: Note[],
  query: string,
  catalog: PropertyCatalog,
) {
  const parsed = parseUnifiedQuery(query, catalog);
  if (!parsed.valid) return [];
  return runQueryPipeline({ notes, parsed, catalog }).results;
}
