import type { Note } from "@itonox/notes";
import { lastOpenedSignal, type LastOpened } from "@itonox/properties/timeTags";

export type SortDirection = "asc" | "desc";
export type SortKey = number | string;

/**
 * Sorts items by a property read from each one. Items without a value go
 * last whatever the direction; ties keep their input order (stable sort).
 */
export function sortByProperty<T>(
  items: readonly T[],
  read: (item: T) => SortKey | undefined,
  direction: SortDirection = "desc",
): T[] {
  const sign = direction === "desc" ? -1 : 1;
  return items
    .map((item, index) => ({ item, index, key: read(item) }))
    .sort((a, b) => {
      if (a.key === undefined || b.key === undefined) {
        if (a.key === b.key) return a.index - b.index;
        return a.key === undefined ? 1 : -1;
      }
      if (a.key === b.key) return a.index - b.index;
      return (a.key < b.key ? -1 : 1) * sign;
    })
    .map((entry) => entry.item);
}

/**
 * When a note was last touched, as epoch ms: the later of its last open on
 * this device and its last modification.
 */
export function lastActivityAt(
  note: Pick<Note, "id" | "updated">,
  opened: LastOpened = lastOpenedSignal(),
): number {
  return Math.max(opened[note.id] ?? 0, note.updated);
}

export type DateGroupLabel = "Today" | "Yesterday" | "Earlier";
export type DateGroup<T> = { label: DateGroupLabel; items: T[] };

/** Local-calendar start of the day `offset` days from `now`, in epoch ms. */
export function startOfLocalDay(now: Date, offset = 0): number {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + offset,
  ).getTime();
}

/**
 * Buckets items into Today / Yesterday / Earlier by local calendar day,
 * keeping their order within each bucket and dropping empty buckets.
 */
export function groupByRelativeDate<T>(
  items: readonly T[],
  at: (item: T) => number,
  now: Date = new Date(),
): DateGroup<T>[] {
  const todayStart = startOfLocalDay(now);
  const yesterdayStart = startOfLocalDay(now, -1);
  const groups: DateGroup<T>[] = [
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "Earlier", items: [] },
  ];
  for (const item of items) {
    const ts = at(item);
    const group =
      ts >= todayStart ? groups[0] : ts >= yesterdayStart ? groups[1] : groups[2];
    group!.items.push(item);
  }
  return groups.filter((group) => group.items.length > 0);
}
