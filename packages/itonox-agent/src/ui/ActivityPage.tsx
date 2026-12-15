/** @jsxImportSource @solidjs/web */
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { MessageSquare, Search, Sparkles } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { noteTitle } from "@itonox/core/notes";
import type { IndexLogEntry } from "./types";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import "./activity.css";

type JobFilter = "all" | "index" | "chat" | "error";
const filters: [JobFilter, string][] = [
  ["all", "All"],
  ["index", "Indexing"],
  ["chat", "Sidebar"],
  ["error", "Errors"],
];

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
  const app = useApp();
  const [filter, setFilter] = createSignal<JobFilter>("all");

  const shown = createMemo(() =>
    app.indexLog().filter((entry) =>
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
    const log = app.indexLog();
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
    <section class="ai-page rail-scroll">
      <div class="ai-page-inner">
        <header class="ai-page-head">
          <span class="ai-page-icon">
            <Icon icon={Sparkles} size={18} />
          </span>
          <div class="ai-page-heading">
            <h1>AI activity</h1>
            <p>
              Background indexing by Haiku 5.5 and Claude sidebar requests.
              Keeps the last 50 jobs.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={!app.indexLog().length}
            onClick={() => app.clearIndexLog()}
          >
            Clear log
          </Button>
        </header>

        <dl class="ai-stats">
          <For each={stats()} keyed={(stat) => stat[0]}>
            {(stat) => (
              <div>
                <dt>{stat()[0]}</dt>
                <dd>{stat()[1].toLocaleString()}</dd>
              </div>
            )}
          </For>
        </dl>

        <SegmentedControl
          class="ai-filters"
          aria-label="Filter jobs"
          value={filter()}
          onValueChange={(value: string | null) =>
            setFilter((value ?? "all") as JobFilter)
          }
        >
          <SegmentedControlIndicator />
          <For each={filters}>
            {([value, label]) => (
              <SegmentedControlItem value={value}>{label}</SegmentedControlItem>
            )}
          </For>
        </SegmentedControl>

        <Show when={app.indexProgress() || app.runningChat()}>
          <div class="ai-running" role="status">
            <span class="ai-pulse" aria-hidden="true" />
            <div>
              <Show when={app.indexProgress()}>{(text) => <p>{text()}</p>}</Show>
              <Show when={app.runningChat()}>
                {(id) => (
                  <p>
                    {app.notesById().has(id())
                      ? `Claude is working on “${noteTitle(app.notesById().get(id())!) || "Untitled"}”…`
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
            <div class="ai-empty">
              <Icon icon={Sparkles} size={22} />
              <p>No AI jobs here yet.</p>
            </div>
          }
        >
          <ol class="ai-jobs">
            <For each={shown()} keyed={(entry) => entry.id}>
              {(entry) => (
                <li class="ai-job" data-status={jobStatus(entry())}>
                  <span class="ai-job-icon">
                    <Icon
                      icon={entry().kind === "chat" ? MessageSquare : Search}
                      size={15}
                    />
                  </span>
                  <div class="ai-job-body">
                    <div class="ai-job-head">
                      <strong>
                        {entry().kind === "chat"
                          ? "Sidebar request"
                          : entry().auto
                            ? "Background indexing"
                            : "Manual indexing"}
                      </strong>
                      <span class="ai-chip">{entry().model}</span>
                      <Show when={jobStatus(entry()) !== "done"}>
                        <span class="ai-chip" data-status={jobStatus(entry())}>
                          {jobStatus(entry()) === "error" ? "Failed" : "Stopped"}
                        </span>
                      </Show>
                      <time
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
                    <p class="ai-job-meta">{jobMeta(entry())}</p>
                    <Show when={entry().prompt}>
                      {(prompt) => (
                        <blockquote class="ai-job-prompt">{prompt()}</blockquote>
                      )}
                    </Show>
                    <Show when={entry().error}>
                      {(error) => <p class="ai-job-error">{error()}</p>}
                    </Show>
                    <Show when={entry().notes.length}>
                      <ul class="ai-job-notes">
                        <For each={entry().notes} keyed={(item) => item.id}>
                          {(item) => (
                            <li>
                              <div class="ai-job-note-head">
                                <button
                                  type="button"
                                  class="ai-job-note"
                                  disabled={!app.notesById().has(item().id)}
                                  onClick={() => app.open(item().id)}
                                >
                                  {item().title || "Untitled"}
                                </button>
                                <For each={item().added}>
                                  {(tag) => <span class="ai-tag">+#{tag}</span>}
                                </For>
                                <Show when={item().skipped}>
                                  <span class="ai-job-muted">
                                    changed during the run, will retry
                                  </span>
                                </Show>
                              </div>
                              <Show when={item().description}>
                                {(text) => <p class="ai-job-muted">{text()}</p>}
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
