import { isSameDay, isSameMonth, isSameWeek, subDays } from "date-fns";
import { createSignal } from "solid-js";
import { readPreference, writePreference } from "@nox/core/preferences";

/**
 * When each note was last opened on this device, as epoch milliseconds by
 * note id. Kept out of the note files: opening a note should not rewrite
 * (and git-sync) the whole note.
 */
export type LastOpened = Record<string, number>;

const lastOpenedKey = "lastOpened";

function loadLastOpened(): LastOpened {
  const value = readPreference(lastOpenedKey);
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" && Number.isFinite(entry[1]),
    ),
  );
}

// The last-opened store, shared by the UI and by tag queries.
let lastOpened = loadLastOpened();
/** The last-opened map as a signal; readers update when a note is opened. */
const [lastOpenedSignal, setLastOpenedSignal] = createSignal(lastOpened);
/** Bumps only when a note's `opened:` time bucket changes (e.g. first open today). */
const [openedBucketSignal, setOpenedBucket] = createSignal(0);
export { lastOpenedSignal, openedBucketSignal };

export function recordOpened(id: string, at = Date.now()) {
  const previous = lastOpened[id];
  const bucketChanged = previous === undefined || !isSameDay(previous, at);
  lastOpened = { ...lastOpened, [id]: at };
  writePreference(lastOpenedKey, lastOpened);
  setLastOpenedSignal(lastOpened);
  if (bucketChanged) setOpenedBucket((v) => v + 1);
}

// One shared minute timer for day changes, started by the first reader.
const [todaySignal, setTodaySignal] = createSignal(new Date().toDateString());
let timer: ReturnType<typeof setInterval> | undefined;
function ensureTimer() {
  if (timer || typeof setInterval === "undefined") return;
  timer = setInterval(() => setTodaySignal(new Date().toDateString()), 60_000);
}

/** Today's date; readers update only when the day changes. */
export function today(): string {
  ensureTimer();
  return todaySignal();
}

/** The relative periods a date property can match, most specific first. */
export const timeBuckets = [
  "today",
  "yesterday",
  "this-week",
  "this-month",
] as const;

export type TimeBucket = (typeof timeBuckets)[number];

/** Whether a time falls in a relative period. Weeks start on Monday. */
export function inTimeBucket(timestamp: number, bucket: TimeBucket, now: number) {
  if (bucket === "today") return isSameDay(timestamp, now);
  if (bucket === "yesterday") return isSameDay(timestamp, subDays(now, 1));
  if (bucket === "this-week") return isSameWeek(timestamp, now, { weekStartsOn: 1 });
  return isSameMonth(timestamp, now);
}
