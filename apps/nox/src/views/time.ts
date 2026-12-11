import { format, formatDistanceStrict } from "date-fns";

/** "just now", "5 minutes ago", "3 days ago", … */
export function relativeTime(timestamp: number, now: number) {
  if (Math.abs(now - timestamp) < 60_000) return "just now";
  return formatDistanceStrict(timestamp, now, { addSuffix: true });
}

/** Full date and time, e.g. "Dec 9, 2026, 2:05 PM". */
export function fullTime(timestamp: number) {
  return format(timestamp, "PPp");
}
