import { parentsFromChains } from "@itonox/tags/tagParents";
import { oneNoteLevels } from "@itonox/onenote-sync/tags";
import type { OneNoteLink } from "@itonox/onenote-sync/types";

/** Notebook > section group > section, from the synced pages' links. */
export function oneNoteParents(
  links: Iterable<OneNoteLink | undefined>,
): Map<string, string[]> {
  const chains: string[][] = [];
  for (const link of links) if (link) chains.push([...oneNoteLevels(link).keys()]);
  return parentsFromChains(chains);
}
