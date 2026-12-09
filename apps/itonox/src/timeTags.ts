import { isSameDay, isSameMonth, isSameWeek, subDays } from "date-fns";
import { useSyncExternalStore } from "react";
import type { Note } from "./notes";

/**
 * When each note was last opened on this device, as epoch milliseconds by
 * note id. Kept out of the note files: opening a note should not rewrite
 * (and git-sync) the whole note.
 */
export type LastOpened = Record<string, number>;

const lastOpenedKey = "itonox-last-opened";

export function loadLastOpened(): LastOpened {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(lastOpenedKey) ?? "{}",
    );
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === "number" && Number.isFinite(entry[1]),
      ),
    );
  } catch {
    return {};
  }
}

export function saveLastOpened(value: LastOpened) {
  try {
    localStorage.setItem(lastOpenedKey, JSON.stringify(value));
  } catch {}
}

// The last-opened store, shared by the UI and by tag queries.
let lastOpened: LastOpened | undefined;
const openedListeners = new Set<() => void>();

export function getLastOpened(): LastOpened {
  return (lastOpened ??= loadLastOpened());
}

export function recordOpened(id: string, at = Date.now()) {
  lastOpened = { ...getLastOpened(), [id]: at };
  saveLastOpened(lastOpened);
  for (const notify of openedListeners) notify();
}

/** The last-opened map; components re-render when a note is opened. */
export function useLastOpened() {
  return useSyncExternalStore((listener) => {
    openedListeners.add(listener);
    return () => openedListeners.delete(listener);
  }, getLastOpened);
}

// One shared minute timer for relative times and day changes.
const minuteListeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let minute = Date.now();
function subscribeMinute(listener: () => void) {
  minuteListeners.add(listener);
  if (!timer) {
    minute = Date.now();
    timer = setInterval(() => {
      minute = Date.now();
      for (const notify of minuteListeners) notify();
    }, 60_000);
  }
  return () => {
    minuteListeners.delete(listener);
    if (!minuteListeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** The current time, updated each minute. */
export function useMinute() {
  return useSyncExternalStore(subscribeMinute, () => minute);
}

/** Today's date; components re-render only when the day changes. */
export function useToday() {
  return useSyncExternalStore(subscribeMinute, () =>
    new Date(minute).toDateString(),
  );
}

/** The relative periods a time-tag can name, most specific first. */
export const timeBuckets = [
  "today",
  "yesterday",
  "this-week",
  "this-month",
] as const;

const timeTagPattern = /^(opened|modified):/;
export function isTimeTag(tag: string) {
  return timeTagPattern.test(tag);
}

function buckets(timestamp: number, now: number) {
  const week = { weekStartsOn: 1 } as const;
  return [
    isSameDay(timestamp, now) && "today",
    isSameDay(timestamp, subDays(now, 1)) && "yesterday",
    isSameWeek(timestamp, now, week) && "this-week",
    isSameMonth(timestamp, now) && "this-month",
  ].filter((bucket): bucket is (typeof timeBuckets)[number] => !!bucket);
}

/**
 * Automatic tags for when a note was last modified and opened, relative to
 * now: `modified:today`, `opened:this-week`, … A note opened today is also
 * `opened:this-week` and `opened:this-month`. Weeks start on Monday.
 */
export function timeTags(note: Note, now = Date.now()) {
  const opened = getLastOpened()[note.id];
  return [
    ...buckets(note.updated, now).map((bucket) => `modified:${bucket}`),
    ...(opened === undefined
      ? []
      : buckets(opened, now).map((bucket) => `opened:${bucket}`)),
  ];
}
