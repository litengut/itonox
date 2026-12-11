import { parentsFromChains } from "@itonox/tags/tagParents";
import { oneNoteLevels } from "../../onenote/tags";
import type { OneNoteLink } from "../../onenote/types";

/** Notebook > section group > section, from the synced pages' links. */
export function oneNoteParents(
  links: Iterable<OneNoteLink | undefined>,
): Map<string, string[]> {
  const chains: string[][] = [];
  for (const link of links) if (link) chains.push([...oneNoteLevels(link).keys()]);
  return parentsFromChains(chains);
}
