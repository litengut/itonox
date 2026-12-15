import type { ExcalidrawElement } from "@excalidraw/element/types";
import { elementSearchText } from "@itonox/canvas/data";
import { needsIndex } from "@itonox/agent/aiIndex";
import { readTags, tagSearchName } from "@itonox/query/tags";
import { isKind, noteModified, noteText, noteTitle, type Note } from "@itonox/core/notes";
import type { PropertyCatalog } from "@itonox/core/properties";
import { parseOperator } from "./tagQuery";
import { indexSearchText, scoreSearchTerm, searchTerms } from "./fuzzySearch";
import {
  matchPropertyTerm,
  parsePropertyTerm,
  type PropertyTerm,
} from "./query";


function indexNote(note: Note) {
  const body = noteText(note);
  return {
    title: indexSearchText(noteTitle(note)),
    body: indexSearchText(body),
    tags: indexSearchText(readTags(note).join("\n")),
    ai: indexSearchText(
      needsIndex(note)
        ? ""
        : [note.properties?.description, note.properties?.terms, note.properties?.summary]
            .filter(Boolean)
            .join("\n"),
    ),
  };
}

const noteIndexes = new WeakMap<Note, ReturnType<typeof indexNote>>();
const elementIndexes = new WeakMap<
  ExcalidrawElement,
  ReturnType<typeof indexSearchText>
>();

// Whole quoted terms, terms ending in a quoted value (`status:"in progress"`),
// then plain words.
const searchTokenPattern =
  /"(?:[^"\\]|\\.)*"|[^\s"]+(?:"(?:[^"\\]|\\.)*")?|"/g;

function unquoteTerm(term: string) {
  const parts = /^([^"]*)("(?:[^"\\]|\\.)*")$/.exec(term);
  if (!parts) return term;
  try {
    return parts[1]! + JSON.parse(parts[2]!);
  } catch {
    return term.replace(/"/g, "");
  }
}

/**
 * Search notes: `#tag` filters by plain tag, property terms (`priority:>3`,
 * `created:2026-01-01`, `modified:today`) by property, the rest is fuzzy text.
 */
export function searchNotes(
  notes: Note[],
  query: string,
  catalog: PropertyCatalog,
) {
  const tags: string[] = [];
  const properties: PropertyTerm[] = [];
  const operators: NonNullable<ReturnType<typeof parseOperator>>[] = [];
  const words: string[] = [];
  for (const raw of query.match(searchTokenPattern) ?? []) {
    // `date:` is the older name of the `created:` filter.
    const term = unquoteTerm(raw).replace(/^date:/i, "created:");
    if (term.startsWith("#")) {
      tags.push(term.slice(1).toLowerCase());
      continue;
    }
    const operator = term.includes(":") ? parseOperator(term) : null;
    if (operator) {
      operators.push(operator);
      continue;
    }
    const property = term.includes(":")
      ? parsePropertyTerm(term, catalog)
      : null;
    if (property) properties.push(property);
    else words.push(term);
  }
  const terms = searchTerms(words.join(" "));
  const now = Date.now();

  return notes
    .flatMap((note) => {
      const own = tags.length ? readTags(note) : [];
      if (
        !tags.every((name) =>
          own.some((tag) => tag.toLowerCase() === name || tagSearchName(tag) === name),
        ) ||
        !operators.every(({ operator, argument }) => operator.match(note, argument)) ||
        !properties.every((term) => matchPropertyTerm(term, note, catalog, now))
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
                scoreSearchTerm(index.ai, term) * 8,
              );
        if (!termScore) return [];
        score += termScore;
      }

      let match: ExcalidrawElement | undefined;
      let bestElementScore = 0;
      if (isKind(note, "canvas")) {
        for (const element of note.elements) {
          if (element.isDeleted) continue;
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
      }
      return [{ note, match, score }];
    })
    .sort((a, b) => b.score - a.score || noteModified(b.note) - noteModified(a.note));
}
