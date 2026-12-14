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

/** "Synced 5m ago", or "Not synced yet" without a timestamp. */
export function formatLastSync(lastSyncedAt?: number | null, now = Date.now()): string {
  if (!lastSyncedAt) return "Not synced yet";
  const seconds = Math.max(0, Math.floor((now - lastSyncedAt) / 1000));
  if (seconds < 45) return "Synced just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Synced ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Synced ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Synced ${days}d ago`;
}
