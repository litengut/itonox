/** @jsxImportSource @solidjs/web */
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { MessageSquare, Search, Sparkles } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { noteTitle } from "@nox/core/notes";
import type { IndexLogEntry } from "./types";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import "./activity.css";
import { cn } from "@nox/ui/cn";
import {
  segmentedCompact,
  segmentedCompactIndicator,
  segmentedCompactItem,
} from "@nox/ui/styles";
import { useServices } from "@nox/core/extensions";

type JobFilter = "all" | "index" | "chat" | "error";
const filters: [JobFilter, string][] = [
  ["all", "All"],
  ["index", "Indexing"],
  ["chat", "Sidebar"],
  ["error", "Errors"],
];

const chip =
  "rounded-full bg-surface-2 px-[7px] py-px text-[11px] font-medium text-surface-muted data-[status=error]:bg-danger-soft data-[status=error]:text-danger data-[status=stopped]:bg-warning/18";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function jobStatus(entry: IndexLogEntry) {
  return entry.error ? "error" : entry.stopped ? "stopped" : "done";
}

function jobMeta(entry: IndexLogEntry) {
  const chat = entry.kind === "chat";
  return [
    `${(entry.durationMs / 1000).toFixed(1)}s`,
    chat
      ? entry.actions
        ? plural(entry.actions, "action")
        : ""
      : plural(entry.notes.length, "note"),
    entry.tokens ? `${entry.tokens.toLocaleString()} tokens` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** AI activity: background indexing and Claude sidebar jobs. */
export function ActivityPage() {
  const services = useServices();
  const [filter, setFilter] = createSignal<JobFilter>("all");

  const shown = createMemo(() =>
    services.aiIndex.indexLog().filter((entry) =>
      filter() === "all"
        ? true
        : filter() === "error"
          ? !!entry.error
          : filter() === "chat"
            ? entry.kind === "chat"
            : entry.kind !== "chat",
    ),
  );
  const stats = createMemo(() => {
    const log = services.aiIndex.indexLog();
    return [
      ["Jobs", log.length],
      [
        "Notes indexed",
        log
          .filter((e) => e.kind !== "chat")
          .reduce((n, e) => n + e.notes.filter((x) => x.description).length, 0),
      ],
      [
        "Tags added",
        log.reduce((n, e) => n + e.notes.reduce((m, x) => m + x.added.length, 0), 0),
      ],
      ["Errors", log.filter((e) => e.error).length],
    ] as [string, number][];
  });

  return (
    <section class="ai-page rail-scroll h-full overflow-y-auto px-8 pt-9 pb-12">
      <div class="mx-auto flex max-w-[760px] flex-col gap-[18px]">
        <header class="flex items-start gap-3">
          <span class="grid size-[38px] flex-none place-items-center rounded-md bg-accent-soft text-accent">
            <Icon icon={Sparkles} size={18} />
          </span>
          <div class="min-w-0 flex-1">
            <h1 class="text-[22px] font-[650] tracking-[-0.02em]">AI activity</h1>
            <p class="mt-[3px] text-[12.5px] leading-[1.45] text-surface-muted">
              Background indexing by Haiku 5.5 and Claude sidebar requests.
              Keeps the last 50 jobs.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={!services.aiIndex.indexLog().length}
            onClick={() => services.aiIndex.clearIndexLog()}
          >
            Clear log
          </Button>
        </header>

        <dl class="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2.5">
          <For each={stats()} keyed={(stat) => stat[0]}>
            {(stat) => (
              <div class="rounded-lg bg-surface-2 px-3.5 py-3">
                <dt class="text-[11.5px] font-medium text-surface-muted">
                  {stat()[0]}
                </dt>
                <dd class="mt-0.5 text-[22px] font-[650] tracking-[-0.02em] tabular-nums">
                  {stat()[1].toLocaleString()}
                </dd>
              </div>
            )}
          </For>
        </dl>

        <SegmentedControl
          class={cn(segmentedCompact, "self-start")}
          aria-label="Filter jobs"
          value={filter()}
          onValueChange={(value: string | null) =>
            setFilter((value ?? "all") as JobFilter)
          }
        >
          <SegmentedControlIndicator class={segmentedCompactIndicator} />
          <For each={filters}>
            {([value, label]) => (
              <SegmentedControlItem
                value={value}
                class={segmentedCompactItem}
              >
                {label}
              </SegmentedControlItem>
            )}
          </For>
        </SegmentedControl>

        <Show when={services.aiIndex.indexProgress() || services.chat.runningChat()}>
          <div
            class="flex items-center gap-2.5 rounded-lg bg-accent-soft px-3.5 py-[11px] text-[12.5px]"
            role="status"
          >
            <span
              class="size-2 flex-none animate-[ai-pulse_1.4s_ease-in-out_infinite] rounded-full bg-accent"
              aria-hidden="true"
            />
            <div>
              <Show when={services.aiIndex.indexProgress()}>{(text) => <p>{text()}</p>}</Show>
              <Show when={services.chat.runningChat()}>
                {(id) => (
                  <p>
                    {services.notes.byId().has(id())
                      ? `Claude is working on “${noteTitle(services.notes.byId().get(id())!) || "Untitled"}”…`
                      : "Claude is working across your library…"}
                  </p>
                )}
              </Show>
            </div>
          </div>
        </Show>

        <Show
          when={shown().length}
          fallback={
            <div class="flex flex-col items-center gap-2 py-12 text-surface-muted">
              <Icon icon={Sparkles} size={22} />
              <p>No AI jobs here yet.</p>
            </div>
          }
        >
          <ol class="flex flex-col">
            <For each={shown()} keyed={(entry) => entry.id}>
              {(entry) => (
                <li
                  class="group flex gap-3 border-t border-border px-0.5 py-3.5 first:border-t-0"
                  data-status={jobStatus(entry())}
                >
                  <span class="grid size-7 flex-none place-items-center rounded-[9px] bg-surface-2 text-surface-muted group-data-[status=error]:bg-danger-soft group-data-[status=error]:text-danger">
                    <Icon
                      icon={entry().kind === "chat" ? MessageSquare : Search}
                      size={15}
                    />
                  </span>
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <strong class="text-[13px] font-semibold">
                        {entry().kind === "chat"
                          ? "Sidebar request"
                          : entry().auto
                            ? "Background indexing"
                            : "Manual indexing"}
                      </strong>
                      <span class={chip}>{entry().model}</span>
                      <Show when={jobStatus(entry()) !== "done"}>
                        <span class={chip} data-status={jobStatus(entry())}>
                          {jobStatus(entry()) === "error" ? "Failed" : "Stopped"}
                        </span>
                      </Show>
                      <time
                        class="ml-auto text-[11.5px] text-surface-muted"
                        datetime={new Date(entry().at).toISOString()}
                        title={new Date(entry().at).toLocaleString()}
                      >
                        {new Date(entry().at).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </time>
                    </div>
                    <p class="mt-[3px] text-[12px] text-surface-muted">{jobMeta(entry())}</p>
                    <Show when={entry().prompt}>
                      {(prompt) => (
                        <blockquote class="mt-2 border-l-2 border-separator py-0.5 pl-2.5 text-[12.5px] wrap-anywhere whitespace-pre-wrap text-surface-muted">
                          {prompt()}
                        </blockquote>
                      )}
                    </Show>
                    <Show when={entry().error}>
                      {(error) => <p class="mt-2 rounded-sm bg-danger-soft px-2.5 py-2 text-[12.5px] wrap-anywhere text-danger">
                          {error()}
                        </p>}
                    </Show>
                    <Show when={entry().notes.length}>
                      <ul class="mt-2 flex flex-col gap-1.5">
                        <For each={entry().notes} keyed={(item) => item.id}>
                          {(item) => (
                            <li>
                              <div class="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  class="cursor-default text-[12.5px] font-medium text-accent enabled:hover:underline disabled:text-surface-muted"
                                  disabled={!services.notes.byId().has(item().id)}
                                  onClick={() => services.spaces.open({ type: "note", id: item().id })}
                                >
                                  {item().title || "Untitled"}
                                </button>
                                <For each={item().added}>
                                  {(tag) => <span class="rounded-full bg-accent-soft px-1.5 text-[11px] font-medium text-accent">
                                      +#{tag}
                                    </span>}
                                </For>
                                <Show when={item().skipped}>
                                  <span class="text-[12px] leading-[1.45] text-surface-muted">
                                    changed during the run, will retry
                                  </span>
                                </Show>
                              </div>
                              <Show when={item().description}>
                                {(text) => <p class="mt-0.5 text-[12px] leading-[1.45] text-surface-muted">
                                    {text()}
                                  </p>}
                              </Show>
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                  </div>
                </li>
              )}
            </For>
          </ol>
        </Show>
      </div>
    </section>
  );
}
