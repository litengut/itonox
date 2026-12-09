/** @jsxImportSource @solidjs/web */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  onSettled,
} from "solid-js";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/solid/collapsible";
import {
  ArrowDown,
  Asterisk,
  Brain,
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  Copy,
  FileText,
  ListChecks,
  ListTree,
  LoaderCircle,
  MessageSquarePlus,
  PenLine,
  RefreshCw,
  RotateCcw,
  Search,
  Shapes,
  Sigma,
  Tags,
  Terminal,
  TriangleAlert,
  WandSparkles,
  Wrench,
  X,
} from "lucide";
import type { AgentStep, ChatMessage, Note } from "../notes";
import { noteDescription } from "../notes";
import { useApp } from "../app/context";
import type { PromptSubmission } from "../app/types";
import { Icon, type IconNode } from "../ui/Icon";
import { Button } from "../ui/Button";
import { Markdown } from "../ui/Markdown";
import { PromptInput } from "./PromptInput";
import "./claude.css";

type Suggestion = readonly [IconNode, string, string];

const commonSuggestions: Suggestion[] = [
  [
    ListTree,
    "Summarize this note",
    "Read the current note and summarize its main points.",
  ],
  [
    Tags,
    "Tag this note",
    "Read the current note and set 2-4 fitting tags. Reuse tags from related notes where possible.",
  ],
  [
    Search,
    "Find related notes",
    "Search my other notes for anything related to this one and explain how they connect.",
  ],
];

const kindSuggestions: Record<Note["kind"], Suggestion[]> = {
  canvas: [
    [
      Shapes,
      "Turn this into a diagram",
      "Read the canvas and add a clean, labeled diagram that organizes its ideas. Place it beside the existing content.",
    ],
    [
      Sigma,
      "Explain the math",
      "Find the formulas on this canvas and add a short Markdown explanation next to them.",
    ],
    [
      ListChecks,
      "Suggest next steps",
      "Read the current note and suggest practical next steps.",
    ],
  ],
  markdown: [
    [
      WandSparkles,
      "Continue writing",
      "Read the note and append a natural continuation in the same style.",
    ],
    [
      ListChecks,
      "Extract action items",
      "Read the note and append a checklist of the action items it contains.",
    ],
  ],
};

function formatDuration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 1) return "less than 1s";
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

function stepIcon(step: AgentStep): IconNode {
  if (step.status === "running") return LoaderCircle;
  if (step.status === "failed") return TriangleAlert;
  switch (step.kind) {
    case "reasoning":
      return Brain;
    case "plan":
      return ListChecks;
    case "command":
      return Terminal;
    case "error":
      return TriangleAlert;
    default:
      return Wrench;
  }
}

function StepRow(props: { step: AgentStep }) {
  const [open, setOpen] = createSignal(false);
  const long = () =>
    props.step.kind === "reasoning" && (props.step.detail?.length ?? 0) > 0;
  return (
    <li
      class="agent-step"
      data-status={props.step.status}
      data-kind={props.step.kind}
    >
      <div class="agent-step-row">
        <span class="agent-step-icon">
          <Icon
            icon={stepIcon(props.step)}
            size={13}
            class={props.step.status === "running" ? "spin" : undefined}
          />
        </span>
        <Show
          when={long()}
          fallback={
            <>
              <span class="agent-step-label">{props.step.label}</span>
              <Show when={props.step.detail}>
                <span class="agent-step-detail" title={props.step.detail}>
                  {props.step.detail}
                </span>
              </Show>
            </>
          }
        >
          <button
            type="button"
            class="agent-step-label agent-step-toggle"
            aria-expanded={open() ? "true" : "false"}
            onClick={() => setOpen(!open())}
          >
            {props.step.label}
            <Icon icon={ChevronRight} size={12} class="agent-step-chevron" />
          </button>
        </Show>
      </div>
      <Show when={long() && open()}>
        <Markdown class="agent-step-thought" text={props.step.detail ?? ""} />
      </Show>
      <Show when={props.step.items}>
        <ul class="agent-plan">
          <For each={props.step.items}>
            {(todo) => (
              <li data-done={todo.completed ? "true" : "false"}>
                <Icon icon={todo.completed ? CircleCheck : Circle} size={12} />
                <span>{todo.text}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </li>
  );
}

function activityLabel(steps: AgentStep[], elapsedMs?: number) {
  const actions = steps.filter((step) => step.kind !== "reasoning").length;
  const parts = [
    actions
      ? `Used Itonox (${actions} action${actions === 1 ? "" : "s"})`
      : "Thought",
  ];
  if (elapsedMs !== undefined) parts.push(formatDuration(elapsedMs));
  return parts.join(" · ");
}

function ActivityRow(props: {
  steps: AgentStep[];
  elapsedMs?: number;
  running?: boolean;
  label?: string;
}) {
  return (
    <Collapsible
      class="turn-activity"
      data-running={props.running ? "true" : "false"}
      disabled={!props.steps.length}
    >
      <CollapsibleTrigger class="turn-activity-trigger">
        <Show when={props.running}>
          <span class="claude-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </Show>
        <span class="turn-activity-label">
          {props.label ?? activityLabel(props.steps, props.elapsedMs)}
        </span>
        <Show when={props.steps.length}>
          <Icon icon={ChevronRight} size={13} class="turn-activity-chevron" />
        </Show>
      </CollapsibleTrigger>
      <CollapsiblePanel class="turn-activity-panel">
        <ul class="agent-steps">
          <For each={props.steps}>{(step) => <StepRow step={step} />}</For>
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function TurnActivity(props: { entry: ChatMessage }) {
  const steps = createMemo<AgentStep[]>(
    () =>
      props.entry.steps ??
      (props.entry.actions ?? []).map((label, index) => ({
        id: String(index),
        kind: "tool" as const,
        label,
        status: "done" as const,
      })),
  );
  return (
    <Show when={props.entry.elapsedMs !== undefined}>
      <ActivityRow steps={steps()} elapsedMs={props.entry.elapsedMs} />
    </Show>
  );
}

function Chat(props: { note: Note }) {
  const app = useApp();
  let viewport!: HTMLDivElement;
  let log!: HTMLDivElement;
  let input: HTMLTextAreaElement | undefined;
  let stick = true;
  let copiedTimer: number | undefined;

  const [away, setAway] = createSignal(false);
  const [clock, setClock] = createSignal(0);
  const [copied, setCopied] = createSignal<number | null>(null);
  const [copyError, setCopyError] = createSignal(false);

  const messages = () => props.note.conversation?.messages ?? [];
  const running = () => app.runningNote() === props.note.id;
  const unavailable = () => {
    const other = app.runningNote();
    return other !== null && other !== props.note.id
      ? "Claude is working in another note. You can draft a prompt here."
      : null;
  };
  const canSend = () => !running() && unavailable() === null;
  const live = () => {
    const turn = app.liveTurn();
    return turn && turn.noteId === props.note.id ? turn : null;
  };
  const started = () => {
    const last = messages().at(-1);
    return last?.role === "You" ? last.createdAt : undefined;
  };
  const lastPrompt = () => messages().findLast((m) => m.role === "You");
  const suggestions = () => [
    ...kindSuggestions[props.note.kind],
    ...commonSuggestions,
  ];
  const chatTitle = () => {
    const first = messages().find((m) => m.role === "You")?.text;
    return first ? first.replace(/\s+/g, " ").slice(0, 80) : props.note.title;
  };
  const draft = () => app.drafts()[props.note.id] ?? "";

  const sendPrompt = (text: string) =>
    void app.send({ text, attachments: [], effort: "" });
  const send = (submission: PromptSubmission) => {
    stick = true;
    setAway(false);
    void app.send(submission);
  };

  const toEnd = (smooth = false) =>
    viewport.scrollTo({
      top: viewport.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  const focusInput = () => input?.focus({ preventScroll: true });

  onSettled(() => {
    const observer = new ResizeObserver(() => {
      if (stick) toEnd();
    });
    observer.observe(log);
    toEnd();
    focusInput();
    return () => {
      observer.disconnect();
      window.clearTimeout(copiedTimer);
    };
  });

  // Jump to the end when the user sends something.
  createEffect(
    () => messages().length,
    () => {
      if (messages().at(-1)?.role === "You") {
        stick = true;
        setAway(false);
        toEnd();
      }
    },
    { defer: true },
  );

  // Tick the elapsed clock once a second while a turn runs.
  createEffect(
    () => (running() ? (started() ?? 0) : null),
    (value) => {
      if (value === null) return;
      const tick = () => setClock(Date.now());
      tick();
      const timer = window.setInterval(tick, 1000);
      return () => window.clearInterval(timer);
    },
  );

  const liveLabel = () => {
    const turn = live();
    const last = turn?.steps.at(-1);
    const start = started();
    return [
      app.stopping()
        ? "Stopping…"
        : last?.status === "running"
          ? `${last.label}…`
          : turn?.steps.length
            ? activityLabel(turn.steps)
            : "Thinking…",
      start !== undefined && clock() >= start + 1000
        ? formatDuration(clock() - start)
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const copy = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(index);
      setCopyError(false);
      window.clearTimeout(copiedTimer);
      copiedTimer = window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopyError(true);
    }
  };

  const isLast = (index: number) => index === messages().length - 1;

  return (
    <section class="claude-panel" aria-label="Claude sidebar">
      <header class="claude-header">
        <Icon icon={Asterisk} size={18} class="claude-spark" />
        <span class="claude-title" title={chatTitle()}>
          {chatTitle()}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Refresh AI summary and tags"
          aria-label="Refresh AI summary and tags"
          disabled={app.indexing()}
          onClick={() => void app.buildIndex(props.note.id)}
        >
          <Icon
            icon={RefreshCw}
            size={14}
            class={app.indexing() ? "spin" : undefined}
          />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="New chat"
          aria-label="New chat"
          disabled={running() || !messages().length}
          onClick={() => {
            app.newChat(props.note.id);
            focusInput();
          }}
        >
          <Icon icon={MessageSquarePlus} size={14} />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Close Claude"
          aria-label="Close Claude"
          onClick={() => app.setShowClaude(false)}
        >
          <Icon icon={X} size={14} />
        </Button>
      </header>

      <div class="claude-thread">
        <div
          class="claude-viewport scroll-on-move"
          ref={viewport}
          role="log"
          aria-label="Conversation"
          onScroll={() => {
            const gap =
              viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
            stick = gap < 24;
            setAway(!stick);
          }}
        >
          <div class="claude-log" ref={log} data-empty={!messages().length}>
            <Show when={!messages().length}>
              <section class="claude-starters" aria-label="Suggested prompts">
                <h3>
                  What should we do with this{" "}
                  {props.note.kind === "canvas" ? "canvas" : "note"}?
                </h3>
                <div class="claude-context" title={props.note.title}>
                  <span class="claude-context-icon" aria-hidden="true">
                    <Icon
                      icon={props.note.kind === "canvas" ? PenLine : FileText}
                      size={14}
                    />
                  </span>
                  <div class="claude-context-body">
                    <div class="claude-context-name">{props.note.title}</div>
                    <div class="claude-context-description">
                      {noteDescription(props.note) ??
                        "Claude can read, search, and edit your notes."}
                    </div>
                    <Show when={props.note.tags?.length}>
                      <div class="claude-context-tags">
                        <For each={props.note.tags?.slice(0, 6)}>
                          {(tag) => <span>#{tag}</span>}
                        </For>
                      </div>
                    </Show>
                  </div>
                </div>
                <div class="claude-suggestions">
                  <For each={suggestions()}>
                    {([icon, label, prompt]) => (
                      <button
                        type="button"
                        class="claude-suggestion"
                        disabled={!canSend()}
                        title={prompt}
                        onClick={() => sendPrompt(prompt)}
                      >
                        <Icon icon={icon} size={14} />
                        <span>{label}</span>
                      </button>
                    )}
                  </For>
                </div>
              </section>
            </Show>

            <For each={messages()}>
              {(entry, index) => (
                <Show
                  when={entry.role !== "Status"}
                  fallback={
                    <div class="chat-notice" role="note">
                      <TurnActivity entry={entry} />
                      <div class="chat-status">
                        <Icon icon={TriangleAlert} size={13} />
                        <Markdown text={entry.text} />
                      </div>
                      <Show when={isLast(index()) && lastPrompt()}>
                        <Button
                          variant="outline"
                          size="xs"
                          class="chat-retry"
                          disabled={!canSend()}
                          onClick={() => sendPrompt(lastPrompt()!.text)}
                        >
                          <Icon icon={RotateCcw} size={12} /> Retry
                        </Button>
                      </Show>
                    </div>
                  }
                >
                  <div class="chat-message" data-speaker={entry.role}>
                    <Show
                      when={entry.role === "You"}
                      fallback={
                        <>
                          <TurnActivity entry={entry} />
                          <Markdown text={entry.text} />
                          <div class="chat-footer">
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              title="Copy response"
                              aria-label={
                                copied() === index()
                                  ? "Copied"
                                  : "Copy response"
                              }
                              onClick={() => void copy(entry.text, index())}
                            >
                              <Icon
                                icon={copied() === index() ? Check : Copy}
                                size={13}
                              />
                            </Button>
                            <Show when={isLast(index()) && lastPrompt()}>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                title="Regenerate"
                                aria-label="Regenerate response"
                                disabled={!canSend()}
                                onClick={() => sendPrompt(lastPrompt()!.text)}
                              >
                                <Icon icon={RotateCcw} size={13} />
                              </Button>
                            </Show>
                            <Show when={entry.createdAt !== undefined}>
                              <time
                                datetime={new Date(
                                  entry.createdAt ?? 0,
                                ).toISOString()}
                              >
                                {new Date(
                                  entry.createdAt ?? 0,
                                ).toLocaleTimeString(undefined, {
                                  hour: "numeric",
                                  minute: "2-digit",
                                })}
                              </time>
                            </Show>
                            <Show when={entry.tokens !== undefined}>
                              <span>
                                {(entry.tokens ?? 0).toLocaleString()} tokens
                              </span>
                            </Show>
                          </div>
                        </>
                      }
                    >
                      <div class="chat-bubble">
                        <For each={entry.attachmentNames}>
                          {(name) => (
                            <span class="chat-attachment">
                              <Icon icon={FileText} size={11} />
                              {name}
                            </span>
                          )}
                        </For>
                        <div class="chat-bubble-text">{entry.text}</div>
                      </div>
                    </Show>
                  </div>
                </Show>
              )}
            </For>

            <Show when={running()}>
              <div class="chat-message chat-live" aria-live="polite">
                <Show when={live()?.text}>
                  <Markdown text={live()?.text ?? ""} />
                </Show>
                <ActivityRow
                  running
                  steps={live()?.steps ?? []}
                  label={liveLabel()}
                />
              </div>
            </Show>
          </div>
        </div>
        <Show when={away()}>
          <button
            type="button"
            class="claude-latest"
            onClick={() => {
              stick = true;
              setAway(false);
              toEnd(true);
            }}
          >
            <Icon icon={ArrowDown} size={12} /> Latest
          </button>
        </Show>
      </div>

      <footer class="claude-footer">
        <span class="sr-only" role="status">
          {running()
            ? app.stopping()
              ? "Stopping…"
              : "Claude is working."
            : copyError()
              ? "Could not copy the response."
              : copied() !== null
                ? "Response copied."
                : ""}
        </span>
        <Show when={unavailable()}>
          <p class="chat-status chat-status-note" role="status">
            {unavailable()}
          </p>
        </Show>
        <Show when={copyError()}>
          <p class="chat-status chat-status-note" aria-hidden="true">
            Could not copy the response.
          </p>
        </Show>
        <PromptInput
          inputRef={(element) => (input = element)}
          draft={draft()}
          onDraft={(text) => app.setDraft(props.note.id, text)}
          onSend={send}
          onStop={() => app.stop()}
          running={running()}
          stopping={app.stopping()}
          blocked={unavailable() !== null}
        />
        <p class="claude-disclaimer">
          Claude is AI and can make mistakes. Please double-check responses.
        </p>
      </footer>
    </section>
  );
}

/** The Claude chat for the active note, filling the card it is placed in. */
export function ClaudePanel() {
  const app = useApp();
  const ids = createMemo(() => {
    const id = app.activeNote()?.id;
    return id ? [id] : [];
  });
  // Keyed by note id so switching notes starts with fresh composer state.
  return (
    <For each={ids()}>
      {(id) => (
        <Show when={app.activeNote()?.id === id ? app.activeNote() : undefined}>
          {(note) => <Chat note={note()} />}
        </Show>
      )}
    </For>
  );
}
