/** @jsxImportSource @solidjs/web */
import { createSignal } from "solid-js";
import { Icon, type IconNode } from "@itonox/ui/Icon";
import { fullTime, relativeTime } from "@itonox/ui/time";

// One shared clock, ticking once a minute, started by the first badge.
const [minute, setMinute] = createSignal(Date.now());
let ticking = false;
function useMinute() {
  if (!ticking && typeof window !== "undefined") {
    ticking = true;
    setInterval(() => setMinute(Date.now()), 60_000);
  }
  return minute;
}

/** A standard, automatic tag showing a timestamp relative to now. */
export function TimeBadge(props: {
  label: string;
  icon: IconNode;
  value: number;
}) {
  const clock = useMinute();
  return (
    <span class="note-badge note-time-badge" title={`${props.label} ${fullTime(props.value)}`}>
      <Icon icon={props.icon} size={11} />
      <span class="sr-only">{props.label} </span>
      <time datetime={new Date(props.value).toISOString()}>
        {relativeTime(props.value, Math.max(clock(), Date.now()))}
      </time>
    </span>
  );
}
