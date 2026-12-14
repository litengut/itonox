/** @jsxImportSource @solidjs/web */
import { getEffectiveKeys, keyComboToLabel } from "@itonox/core/keybindings";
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
  Asterisk,
  Blocks,
  FolderTree,
  History,
  Library,
  Brain,
  Maximize2,
  Minimize2,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  Copy,
  FilePlus,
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
import type { AgentStep, ChatMessage, Note } from "@itonox/notes";
import { libraryChatId, noteDescription } from "@itonox/notes";
import { useApp } from "@itonox/core/context";
import type { PromptSubmission } from "./types";
import { Icon, type IconNode } from "@itonox/ui/Icon";
import { Button } from "@itonox/ui/Button";
import { Markdown } from "@itonox/ui/Markdown";
import { readTags } from "@itonox/tags/properties/model";
import { ChatList } from "./ChatList";
import { PromptInput } from "./PromptInput";
import "./claude.css";

type Suggestion = readonly [icon: IconNode, label: string, prompt: string, mode?: "draft"];

const commonSuggestions: Suggestion[] = [
  [
    ListTree,
    "Summarize this note",
    "Summarize this note in chat. Start with the main idea, then list key points and any decisions or open questions the note records.",
  ],
  [
    Tags,
    "Add topic tags",
    "Read this note and add up to three missing topic tags. Reuse existing tags where they fit, keep all current tags and properties, and skip it if the topic is unclear.",
  ],
  [
    Search,
    "Find related notes",
    "Read this note and find up to five other notes that share a specific idea, project or question. Give each title and explain the connection in one sentence. Skip weak matches.",
  ],
];

const librarySuggestions: Suggestion[] = [
  [
    Search,
    "Find notes about…",
    "Rank up to five matches and explain each in one sentence. Find my notes about ",
    "draft",
  ],
  [
    Tags,
    "Tag untagged notes",
    "Find all untagged notes and read each one. Add one to three relevant topic tags, reusing existing tags where possible. Skip empty or unclear notes. Tell me how many you tagged and how many you skipped.",
  ],
  [
    FolderTree,
    "Suggest tag cleanup",
    "Review how I use tags. Suggest the most useful merges, renames or tag folders, with examples and a reason for each. Leave sync tags and properties alone. Wait for my approval before making changes.",
  ],
  [
    FilePlus,
    "Start a new note…",
    "Create and open a Markdown note with a short title, clear sections and relevant topic tags. The note should cover ",
    "draft",
  ],
  [
    ListTree,
    "Show recent notes",
    "List the five most recently updated notes, newest first. Include each title, last update and a one-line summary of the content. Don't guess what changed.",
  ],
];

const kindSuggestions: Record<Note["kind"], Suggestion[]> = {
  canvas: [
    [
      Shapes,
      "Add a diagram",
      "Turn the selected ideas, or the whole canvas if nothing is selected, into a labeled diagram beside the originals. Show only relationships supported by the content. Keep the originals in place and check the layout.",
    ],
    [
      Sigma,
      "Annotate the math",
      "Find the formulas in the selection or, if nothing is selected, on this canvas. Add a short Markdown explanation of each distinct formula beside it. Preserve the originals and flag any unclear notation in chat.",
    ],
    [
      ListChecks,
      "Suggest next steps",
      "Read this canvas and suggest up to three practical next steps in chat. Say which part of the drawing each step addresses and what it would accomplish.",
    ],
  ],
  markdown: [
    [
      WandSparkles,
      "Continue writing",
      "Read this note and append one short passage that picks up where it ends. Match its language, voice and formatting. Avoid repeating earlier points or inventing facts.",
    ],
    [
      ListChecks,
      "Append a checklist",
      "Append a Markdown checklist of unfinished actions explicitly mentioned in this note. Include owners and deadlines only where stated. Skip tasks already on a checklist. If there's nothing to add, leave the note unchanged.",
    ],
  ],
  interactive: [
    [
      Blocks,
      "Build a live view",
      "Build a live view in this interactive note that fits its purpose. Use my actual notes, add a useful filter and handle empty results. Keep existing features and saved state. If the note is blank, start with a searchable list of recent notes. Leave the other notes unchanged.",
    ],
    [
      WandSparkles,
      "Improve the layout",
      "Inspect this interactive note and its rendered layout. Improve spacing, contrast and readability at narrow and wide sizes. Preserve behavior, permissions and saved state, then check the rendered result for clipping or errors.",
    ],
  ],
};

/** "39s", "2m 09s", "1h 05m", as T3 Code formats elapsed time. */
function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (!minutes) return `${seconds}s`;
  const hours = Math.floor(minutes / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours
    ? `${hours}h ${pad(minutes % 60)}m`
    : `${minutes}m ${pad(seconds % 60)}s`;
}

function clockTime(ms: number) {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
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
  if (elapsedMs !== undefined) return `Worked for ${formatDuration(elapsedMs)}`;
  const actions = steps.filter((step) => step.kind !== "reasoning").length;
  const parts = [
    actions
      ? `Used Nox (${actions} action${actions === 1 ? "" : "s"})`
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
    /** When the turn started; shown at the row's end on hover. */
    time?: number;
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
            <Show when={props.time !== undefined}>
              <time
                class="turn-activity-time"
                datetime={new Date(props.time ?? 0).toISOString()}
              >
                {clockTime(props.time ?? 0)}
              </time>
            </Show>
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
      <ActivityRow
        steps={steps()}
        elapsedMs={props.entry.elapsedMs}
        time={
          props.entry.createdAt !== undefined && props.entry.elapsedMs !== undefined
            ? props.entry.createdAt - props.entry.elapsedMs
            : undefined
        }
      />
    </Show>
  );
}

function Chat(props: { chatId: string }) {
  const app = useApp();
  let viewport!: HTMLDivElement;
  let log!: HTMLDivElement;
  let input: HTMLTextAreaElement | undefined;
  let footer!: HTMLElement;
  const [composerHeight, setComposerHeight] = createSignal(0);
  let stick = true;
  let copiedTimer: number | undefined;

  const [away, setAway] = createSignal(false);
  /** "chats" swaps the conversation for the list of every chat. */
  const [view, setView] = createSignal<"chat" | "chats">("chat");
  const [clock, setClock] = createSignal(0);
  const [copied, setCopied] = createSignal<number | null>(null);
  const [copyError, setCopyError] = createSignal(false);

  const full = () => app.claudeFullscreen();
  const openNote = () => app.activeNote();
  const messages = () => app.chatConversation()?.messages ?? [];
  const running = () => app.runningChat() === props.chatId;
  const unavailable = () => {
    const other = app.runningChat();
    return other !== null && other !== props.chatId
      ? "The assistant is working in another chat. You can draft a prompt here."
      : null;
  };
  const canSend = () => !running() && unavailable() === null;
  const live = () => {
    const turn = app.liveTurn();
    return turn && turn.chatId === props.chatId ? turn : null;
  };
  const started = () => {
    const last = messages().at(-1);
    return last?.role === "You" ? last.createdAt : undefined;
  };
  const lastPrompt = () => messages().findLast((m) => m.role === "You");
  const suggestions = () => {
    const note = openNote();
    return note
      ? [...kindSuggestions[note.kind], ...commonSuggestions]
      : librarySuggestions;
  };
  const chatTitle = () => {
    const first = messages().find((m) => m.role === "You")?.text;
    return first ? first.replace(/\s+/g, " ").slice(0, 80) : "Assistant";
  };
  const draft = () => app.drafts()[props.chatId] ?? "";

  const sendPrompt = (text: string, mode?: "draft") => {
    if (mode === "draft") {
      app.setDraft(props.chatId, text);
      requestAnimationFrame(() => {
        if (!input) return;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
      return;
    }
    void app.send({ text, attachments: [], effort: "" });
  };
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
  const returnToChat = () => {
    setView("chat");
    stick = true;
    setAway(false);
    requestAnimationFrame(() => {
      toEnd();
      focusInput();
    });
  };
  const startNewChat = () => {
    app.newChat(props.chatId);
    setView("chat");
    requestAnimationFrame(focusInput);
  };
  const shortcut = () => {
    const combo = getEffectiveKeys(
      "toggle-claude-fullscreen",
      app.keybindings(),
    )[0];
    return combo ? keyComboToLabel(combo) : "";
  };

  // The rail lists every chat in full screen, so the popover list closes.
  createEffect(
    () => full(),
    (isFull) => {
      if (isFull && view() === "chats") setView("chat");
    },
    { defer: true },
  );

  onSettled(() => {
    const observer = new ResizeObserver(() => {
      setComposerHeight(footer.offsetHeight);
      if (stick) toEnd();
    });
    observer.observe(log);
    observer.observe(footer);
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
    () => (running() ? started() ?? 0 : null),
    (value) => {
      if (value === null) return;
      const tick = () => setClock(Date.now());
      tick();
      const timer = window.setInterval(tick, 1000);
      return () => window.clearInterval(timer);
    },
  );

  // "Working for 12s", or the running step, like T3 Code's live row.
  const liveLabel = () => {
    const last = live()?.steps.at(-1);
    const start = started();
    const elapsed =
      start !== undefined && clock() >= start + 1000
        ? formatDuration(clock() - start)
        : "";
    if (app.stopping()) return "Stopping…";
    if (last?.status === "running")
      return [`${last.label}…`, elapsed].filter(Boolean).join(" · ");
    return elapsed ? `Working for ${elapsed}` : "Working…";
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
    <section
      class="claude-panel"
      aria-label={full() ? "Claude" : "Claude sidebar"}
      data-view={view()}
      data-full={full() ? "" : undefined}
        style={`--composer-h:${composerHeight()}px`}
      >
      <Show when={full()}>
        <aside class="claude-rail" aria-label="Chats">
          <div class="claude-rail-head">
            <span class="claude-rail-title">Chats</span>
            <Button
              variant="ghost"
              size="icon-sm"
              title="New chat"
              aria-label="New chat"
              disabled={running() || !messages().length}
              onClick={startNewChat}
            >
              <Icon icon={MessageSquarePlus} size={14} />
            </Button>
          </div>
          <ChatList autoFocus={false} onOpen={returnToChat} />
        </aside>
      </Show>
      <div class="claude-main">
        <header
          class="claude-header"
          onDblClick={(event) => {
            if ((event.target as Element).closest("button")) return;
            app.setClaudeFullscreen(!full());
          }}
        >
          <Icon icon={Asterisk} size={18} class="claude-spark" />
          <Show when={view() === "chat"}>
            <span class="claude-crumb" title={app.activeSpace().name}>
              {app.activeSpace().name}
            </span>
            <span class="claude-crumb-sep" aria-hidden="true">
              /
            </span>
          </Show>
          <span
            class="claude-title"
            title={view() === "chats" ? "Chats" : chatTitle()}
          >
            {view() === "chats" ? "Chats" : chatTitle()}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            title={
              openNote() ? "Refresh AI summary and tags" : "Index changed notes"
            }
            aria-label={
              openNote() ? "Refresh AI summary and tags" : "Index changed notes"
            }
            disabled={app.indexing()}
            onClick={() => void app.buildIndex(openNote()?.id)}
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
            class="claude-history-btn"
            title={view() === "chats" ? "Back to chat" : "All chats"}
            aria-label="All chats"
            aria-pressed={view() === "chats" ? "true" : "false"}
            onClick={() => {
              const next = view() === "chats" ? "chat" : "chats";
              setView(next);
              if (next === "chat") requestAnimationFrame(focusInput);
            }}
          >
            <Icon icon={History} size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="New chat"
            aria-label="New chat"
            disabled={running() || !messages().length}
            onClick={startNewChat}
          >
            <Icon icon={MessageSquarePlus} size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title={`${
              full() ? "Exit full screen" : "Full screen"
            } (${shortcut()})`}
            aria-label={full() ? "Exit full screen" : "Full screen"}
            aria-pressed={full() ? "true" : "false"}
            onClick={() => {
              app.setClaudeFullscreen(!full());
              requestAnimationFrame(focusInput);
            }}
          >
            <Icon icon={full() ? Minimize2 : Maximize2} size={14} />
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

        <Show when={view() === "chats"}>
          <ChatList onOpen={returnToChat} />
        </Show>

        <div class="claude-thread">
          <div
            class="claude-viewport scroll-on-move"
            ref={viewport}
            role="log"
            aria-label="Conversation"
            onScroll={() => {
              const gap =
                viewport.scrollHeight -
                viewport.scrollTop -
                viewport.clientHeight;
              stick = gap < 24;
              setAway(!stick);
            }}
          >
            <div class="claude-log" ref={log} data-empty={!messages().length}>
              <Show when={!messages().length}>
                <section class="claude-starters" aria-label="Suggested prompts">
                  <h3>
                    {(() => {
                      const note = openNote();
                      return note
                        ? `What should we do with this ${
                            note.kind === "canvas"
                              ? "canvas"
                              : note.kind === "interactive"
                              ? "interactive note"
                              : "note"
                          }?`
                        : "What should we do in your library?";
                    })()}
                  </h3>
                  <Show
                    when={openNote()}
                    fallback={
                      <div class="claude-context">
                        <span class="claude-context-icon" aria-hidden="true">
                          <Icon icon={Library} size={14} />
                        </span>
                        <div class="claude-context-body">
                          <div class="claude-context-name">
                            {app.notes().length} notes in {app.spaces().length}{" "}
                            {app.spaces().length === 1 ? "space" : "spaces"}
                          </div>
                          <div class="claude-context-description">
                            Find, create, open, tag, and organize your notes,
                            spaces, and settings with Claude, Antigravity, or
                            Codex.
                          </div>
                        </div>
                      </div>
                    }
                  >
                    {(note) => (
                      <div class="claude-context" title={note().title}>
                        <span class="claude-context-icon" aria-hidden="true">
                          <Icon
                            icon={
                              note().kind === "canvas"
                                ? PenLine
                                : note().kind === "interactive"
                                ? Blocks
                                : FileText
                            }
                            size={14}
                          />
                        </span>
                        <div class="claude-context-body">
                          <div class="claude-context-name">{note().title}</div>
                          <div class="claude-context-description">
                            {noteDescription(note()) ??
                              "Ask the assistant to read, search, or edit your notes."}
                          </div>
                          <Show when={readTags(note()).length}>
                            <div class="claude-context-tags">
                              <For each={readTags(note()).slice(0, 6)}>
                                {(tag) => <span>#{tag}</span>}
                              </For>
                            </div>
                          </Show>
                        </div>
                      </div>
                    )}
                  </Show>
                  <div class="claude-suggestions">
                    <For each={suggestions()}>
                      {([icon, label, prompt, mode]) => (
                        <button
                          type="button"
                          class="claude-suggestion"
                          disabled={!canSend()}
                          title={prompt}
                          onClick={() => sendPrompt(prompt, mode)}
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
                          <div class="chat-user-meta">
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              title="Copy message"
                              aria-label={copied() === index() ? "Copied" : "Copy message"}
                              onClick={() => void copy(entry.text, index())}
                            >
                              <Icon icon={copied() === index() ? Check : Copy} size={13} />
                            </Button>
                            <Show when={entry.createdAt !== undefined}>
                              <time datetime={new Date(entry.createdAt ?? 0).toISOString()}>
                                {clockTime(entry.createdAt ?? 0)}
                              </time>
                            </Show>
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
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                stick = true;
                setAway(false);
                toEnd(true);
              }}
            >
              <Icon icon={ChevronDown} size={14} /> Scroll to end
              <Show when={running()}>
                <span class="claude-latest-summary">· Working</span>
              </Show>
            </button>
          </Show>
        </div>

        <footer class="claude-footer" ref={footer}>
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
            onDraft={(text) => app.setDraft(props.chatId, text)}
            onSend={send}
            onStop={() => app.stop()}
            running={running()}
            stopping={app.stopping()}
            blocked={unavailable() !== null}

            />
          <p class="claude-disclaimer">
            AI can make mistakes. Please double-check responses.
          </p>
        </footer>
      </div>
    </section>
  );
}

/**
 * The Claude sidebar chat, independent from whichever note is currently open.
 */
export function ClaudePanel() {
  return <Chat chatId={libraryChatId} />;
}
