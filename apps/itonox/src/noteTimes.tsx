import { format, formatDistanceStrict } from "date-fns";
import type { ElementType } from "react";
import { Badge } from "./components/ui/badge";
import { useMinute } from "./timeTags";

/** "just now", "5 minutes ago", "3 days ago", … */
export function relativeTime(timestamp: number, now: number) {
  if (Math.abs(now - timestamp) < 60_000) return "just now";
  return formatDistanceStrict(timestamp, now, { addSuffix: true });
}

/** Full date and time, e.g. "Dec 9, 2026, 2:05 PM". */
export function fullTime(timestamp: number) {
  return format(timestamp, "PPp");
}

/** A standard, automatic tag showing a timestamp relative to now. */
export function TimeBadge({
  label,
  icon: Icon,
  value,
}: {
  label: string;
  icon: ElementType;
  value: number;
}) {
  const now = Math.max(useMinute(), Date.now());
  const relative = relativeTime(value, now);
  return (
    <Badge
      variant="outline"
      className="note-time-badge"
      title={`${label} ${fullTime(value)}`}
    >
      <Icon aria-hidden="true" data-icon="inline-start" />
      <span className="sr-only">{label} </span>
      <time dateTime={new Date(value).toISOString()}>{relative}</time>
    </Badge>
  );
}
