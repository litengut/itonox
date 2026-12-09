import { isSameDay, isSameMonth, isSameWeek, subDays } from "date-fns";
import { createSignal } from "solid-js";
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
const [openedSignal, setOpenedSignal] = createSignal<LastOpened>(getLastOpened());
/** Bumps only when a note's `opened:` time bucket changes (e.g. first open today). */
const [openedBucketVersion, setOpenedBucketVersion] = createSignal(0);

let persistTimer: ReturnType<typeof setTimeout> | undefined;
let persistHooked = false;

function scheduleSaveLastOpened() {
  if (typeof window === "undefined") {
    if (lastOpened) saveLastOpened(lastOpened);
    return;
  }
  if (!persistHooked) {
    persistHooked = true;
    window.addEventListener("beforeunload", () => {
      if (persistTimer !== undefined) {
        clearTimeout(persistTimer);
        persistTimer = undefined;
        if (lastOpened) saveLastOpened(lastOpened);
      }
    });
  }
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    if (lastOpened) saveLastOpened(lastOpened);
  }, 500);
}

export function getLastOpened(): LastOpened {
  return (lastOpened ??= loadLastOpened());
}

export function recordOpened(id: string, at = Date.now()) {
  const current = getLastOpened();
  const previous = current[id];
  const bucketChanged = previous === undefined || !isSameDay(previous, at);
  lastOpened = { ...current, [id]: at };
  scheduleSaveLastOpened();
  setOpenedSignal(lastOpened);
  if (bucketChanged) setOpenedBucketVersion((v) => v + 1);
}

/** The last-opened map as a signal; readers update when a note is opened. */
export function lastOpenedSignal(): LastOpened {
  return openedSignal();
}

/** Tracks only changes that affect `opened:` time-tag buckets. */
export function openedBucketSignal(): number {
  return openedBucketVersion();
}

// One shared minute timer for relative times and day changes, started by the
// first reader.
const [minuteSignal, setMinuteSignal] = createSignal(Date.now());
const [todaySignal, setTodaySignal] = createSignal(new Date().toDateString());
let timer: ReturnType<typeof setInterval> | undefined;
function ensureTimer() {
  if (timer || typeof setInterval === "undefined") return;
  timer = setInterval(() => {
    const now = Date.now();
    setMinuteSignal(now);
    setTodaySignal(new Date(now).toDateString());
  }, 60_000);
}

/** The current time, updated each minute. */
export function minute(): number {
  ensureTimer();
  return minuteSignal();
}

/** Today's date; readers update only when the day changes. */
export function today(): string {
  ensureTimer();
  return todaySignal();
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
