import type { Note } from "@nox/core/notes";

/**
 * A search makes a new entry for every note each time any note changes. This
 * keeps the entry a list had before while its note and match are the same, so
 * a keyed row (a sidebar result, an All notes card) updates only for the
 * notes that changed. One reuse per list.
 */
export function entryReuse<E extends { note: Note; match?: { ref?: string } }>() {
  let seen = new Map<string, E>();
  return (list: readonly E[]): E[] => {
    const next = new Map<string, E>();
    const out = list.map((entry) => {
      const before = seen.get(entry.note.id);
      const kept =
        before && before.note === entry.note && before.match?.ref === entry.match?.ref
          ? before
          : entry;
      next.set(entry.note.id, kept);
      return kept;
    });
    seen = next;
    return out;
  };
}
