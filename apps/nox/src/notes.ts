import type { ExcalidrawElement } from "@excalidraw/element/types";
import { elementSearchText, noteCreationDate, noteSource, noteFingerprint, tagSearchName, type Note } from "@itonox/notes";
import { indexSearchText, scoreSearchTerm, searchTerms } from "@itonox/tags/fuzzySearch";
import { isTimeTag, timeTags } from "@itonox/tags/timeTags";

function indexNote(note: Note) {
  const body = noteSource(note);
  const ai = note.ai;
  return {
    title: indexSearchText(note.title),
    body: indexSearchText(body),
    tags: indexSearchText((note.tags ?? []).join("\n")),
    ai: indexSearchText(
      ai && ai.fingerprint === noteFingerprint(note.title, body)
        ? [ai.description, ai.terms, ai.summary].filter(Boolean).join("\n")
        : "",
    ),
  };
}

const noteIndexes = new WeakMap<Note, ReturnType<typeof indexNote>>();
const elementIndexes = new WeakMap<
  ExcalidrawElement,
  ReturnType<typeof indexSearchText>
>();

export function searchNotes(notes: Note[], query: string) {
  const filters = query.toLowerCase().match(/\S+/g) ?? [];
  const tags = filters
    .filter((term) => term.startsWith("#"))
    .map((term) => term.slice(1));
  // `date:` is the older name of the `created:` filter.
  const createdPrefix = /^(?:created|date):/;
  const dates = filters
    .filter((term) => createdPrefix.test(term))
    .map((term) => term.replace(createdPrefix, ""));
  const times = filters.filter(isTimeTag);
  const terms = searchTerms(
    filters
      .filter(
        (term) =>
          !term.startsWith("#") && !createdPrefix.test(term) && !isTimeTag(term),
      )
      .join(" "),
  );
  const now = Date.now();

  return notes
    .flatMap((note) => {
      if (
        !dates.every((date) => noteCreationDate(note) === date) ||
        (times.length > 0 &&
          !times.every((time) => timeTags(note, now).includes(time))) ||
        !tags.every((name) =>
          note.tags?.some(
            (tag) => tag.toLowerCase() === name || tagSearchName(tag) === name,
          ),
        )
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
      for (const element of note.elements) {
        if (element.isDeleted || note.kind !== "canvas") continue;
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
      return [{ note, match, score }];
    })
    .sort((a, b) => b.score - a.score || b.note.updated - a.note.updated);
}
