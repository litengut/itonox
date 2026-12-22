import type { Note } from "@nox/core/notes";

/**
 * Where each note sits in the note list. The lookup is rebuilt when a list it
 * has not seen is read, and carried over to a list that only has edited notes.
 */
export function createNotePositions() {
  let list: readonly Note[] = [];
  let positions = new Map<string, number>();

  function indexOf(notes: readonly Note[], id: string) {
    if (notes !== list) {
      positions = new Map();
      notes.forEach((note, index) => positions.set(note.id, index));
      list = notes;
    }
    return positions.get(id) ?? -1;
  }

  return {
    indexOf,
    find: (notes: readonly Note[], id: string): Note | undefined => notes[indexOf(notes, id)],
    /** `next` holds the same ids in the same order as the list last read. */
    carry(next: readonly Note[]) {
      list = next;
    },
  };
}

/**
 * The ids a new list changes: edited and added notes in `next` order, then the
 * removed ones in `prev` order.
 */
export function changedNoteIds(prev: readonly Note[], next: readonly Note[]): string[] {
  if (prev.length === next.length) {
    const edited: string[] = [];
    let index = 0;
    for (; index < next.length; index++) {
      const before = prev[index]!;
      const after = next[index]!;
      if (before === after) continue;
      if (before.id !== after.id) break;
      edited.push(after.id);
    }
    // Same ids in the same order: nothing was added, removed or moved.
    if (index === next.length) return edited;
  }
  const previous = new Map(prev.map((item) => [item.id, item]));
  const changed = next
    .filter((item) => {
      const edited = previous.get(item.id) !== item;
      previous.delete(item.id);
      return edited;
    })
    .map((item) => item.id);
  return [...changed, ...previous.keys()];
}
