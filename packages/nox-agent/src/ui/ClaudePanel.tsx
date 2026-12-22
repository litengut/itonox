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
import type { AgentStep, ChatMessage } from "@nox/agent/chat";
import { isKind, noteTitle } from "@nox/core/notes";
import { libraryChatId } from "@nox/agent/chat";
import { noteDescription } from "@nox/query/aiIndex";
import { readTags } from "@nox/query/tags";
import type { PromptSubmission } from "./types";
import { Icon, type IconNode } from "@nox/ui/Icon";
import { Button } from "@nox/ui/Button";
import { Markdown } from "@nox/ui/Markdown";
import { ChatList } from "./ChatList";
import { PromptInput } from "./PromptInput";
import "./claude.css";
import { useServices } from "@nox/core/extensions";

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

const kindSuggestions: Record<string, Suggestion[]> = {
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

/** One message in the thread; `group/msg` reveals its footer on hover. */
const chatMessage =
  "chat-message group/msg flex min-w-0 animate-[claude-rise_260ms_var(--ease-out)] flex-col gap-2 not-data-[speaker=You]:px-0.5 data-[speaker=You]:items-end";

/** A dot of the "working" indicator. */
const dot = "size-1 animate-[claude-dot_1.1s_ease-in-out_infinite] rounded-full bg-accent";

function StepRow(props: { step: AgentStep }) {
  const [open, setOpen] = createSignal(false);
  const long = () =>
    props.step.kind === "reasoning" && (props.step.detail?.length ?? 0) > 0;
  return (
    <li
      class="group/step min-w-0 text-[12px] text-surface-muted data-[status=failed]:text-danger"
      data-status={props.step.status}
      data-kind={props.step.kind}
    >
      <div class="flex min-w-0 items-center gap-[7px]">
        <span class="grid flex-none place-items-center group-data-[status=running]/step:text-accent">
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
              <span class="min-w-0 truncate font-medium text-surface-fg">{props.step.label}</span>
              <Show when={props.step.detail}>
                <span
                  class="min-w-0 flex-1 truncate font-mono text-[11px]"
                  title={props.step.detail}>
                  {props.step.detail}
                </span>
              </Show>
            </>
          }
        >
          <button
            type="button"
            class="group/toggle min-w-0 truncate font-medium text-surface-fg inline-flex cursor-default items-center gap-[3px]"
            aria-expanded={open() ? "true" : "false"}
            onClick={() => setOpen(!open())}
          >
            {props.step.label}
            <Icon icon={ChevronRight} size={12} class="transition-[rotate] duration-160 ease-out group-aria-expanded/toggle:rotate-90" />
          </button>
        </Show>
      </div>
      <Show when={long() && open()}>
        <Markdown
          class="mt-1 mb-0.5 ml-5 text-[12px] text-surface-muted" text={props.step.detail ?? ""} />
      </Show>
      <Show when={props.step.items}>
        <ul class="mt-[5px] ml-5 flex flex-col gap-[3px]">
          <For each={props.step.items}>
            {(todo) => (
              <li
                class="group/todo flex items-start gap-1.5 data-[done=true]:text-success"
                data-done={todo.completed ? "true" : "false"}
              >
                <Icon icon={todo.completed ? CircleCheck : Circle} size={12} />
                <span class="group-data-[done=true]/todo:text-surface-muted group-data-[done=true]/todo:line-through">{todo.text}</span>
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
      class="group/turn flex flex-wrap items-center self-stretch data-[running=false]:border-b data-[running=false]:border-border/60 data-[running=false]:pb-1.5"
      data-running={props.running ? "true" : "false"}
      disabled={!props.steps.length}
    >
      <CollapsibleTrigger class="group/trigger -ml-1.5 inline-flex max-w-full cursor-default items-center gap-1.5 rounded-full py-0.5 pr-2 pl-1.5 text-[13px] text-surface-muted tabular-nums transition-[background-color] duration-120 enabled:hover:text-surface-fg group-data-full/panel:text-[14px]">
        <Show when={props.running}>
          <span class="inline-flex gap-[3px]" aria-hidden="true">
            <i class={dot} />
            <i class={`${dot} [animation-delay:0.15s]`} />
            <i class={`${dot} [animation-delay:0.3s]`} />
          </span>
        </Show>
        <span class="truncate">
          {props.label ?? activityLabel(props.steps, props.elapsedMs)}
        </span>
        <Show when={props.steps.length}>
          <Icon icon={ChevronRight} size={13} class="transition-[rotate] duration-180 ease-out group-aria-expanded/trigger:rotate-90" />
        </Show>
      </CollapsibleTrigger>
            <Show when={props.time !== undefined}>
              <time
                class="ml-auto text-[11.5px] text-surface-muted tabular-nums opacity-0 transition-opacity duration-200 group-focus-within/turn:opacity-100 group-hover/turn:opacity-100"
                datetime={new Date(props.time ?? 0).toISOString()}
              >
                {clockTime(props.time ?? 0)}
              </time>
            </Show>
            <CollapsiblePanel class="basis-full overflow-hidden">
        <ul class="mt-1.5 mb-0.5 flex flex-col gap-1.5 border-l-[1.5px] border-border pl-[9px]">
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
  const services = useServices();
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

  const full = () => services.chat.claudeFullscreen();
  const openNote = () => services.spaces.activeNote();
  const messages = () => services.chat.chatConversation()?.messages ?? [];
  const running = () => services.chat.runningChat() === props.chatId;
  const unavailable = () => {
    const other = services.chat.runningChat();
    return other !== null && other !== props.chatId
      ? "The assistant is working in another chat. You can draft a prompt here."
      : null;
  };
  const canSend = () => !running() && unavailable() === null;
  const live = () => {
    const turn = services.chat.liveTurn();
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
      ? [
          ...(kindSuggestions[String(note.properties.kind)] ?? []),
          ...commonSuggestions,
        ]
      : librarySuggestions;
  };
  const chatTitle = () => {
    const first = messages().find((m) => m.role === "You")?.text;
    return first ? first.replace(/\s+/g, " ").slice(0, 80) : "Assistant";
  };
  const draft = () => services.chat.drafts()[props.chatId] ?? "";

  const sendPrompt = (text: string, mode?: "draft") => {
    if (mode === "draft") {
      services.chat.setDraft(props.chatId, text);
      requestAnimationFrame(() => {
        if (!input) return;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
      return;
    }
    void services.chat.send({ text, attachments: [], effort: "" });
  };
  const send = (submission: PromptSubmission) => {
    stick = true;
    setAway(false);
    void services.chat.send(submission);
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
    services.chat.newChat(props.chatId);
    setView("chat");
    requestAnimationFrame(focusInput);
  };
  const shortcut = () => {
    return services.commands.keyLabel("claude.toggleFullscreen");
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
    if (services.chat.stopping()) return "Stopping…";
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
      class="claude-panel group/panel flex h-full min-h-0 text-[13px] text-surface-fg [--chat-gutter:14px] [--chat-w:46rem] data-full:text-[14px] data-full:[--chat-gutter:20px] data-full:max-[760px]:[--chat-gutter:12px]"
      aria-label={full() ? "Claude" : "Claude sidebar"}
      data-view={view()}
      data-full={full() ? "" : undefined}
      style={`--composer-h:${composerHeight()}px`}
    >
      <div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <header
          class="relative z-2 box-border flex h-11 flex-none items-center gap-0.5 pr-2 pl-(--chat-gutter) after:pointer-events-none after:absolute after:inset-[100%_0_auto] after:h-5 after:bg-[linear-gradient(var(--surface),transparent)] group-data-full/panel:h-12"
          onDblClick={(event) => {
            if ((event.target as Element).closest("button")) return;
            services.chat.setClaudeFullscreen(!full());
          }}
        >
          <Icon icon={Asterisk} size={18} class="mr-1.5 text-accent" />
          <Show when={view() === "chat"}>
            <span
              class="max-w-[35%] flex-[0_1_auto] truncate text-surface-muted"
              title={services.spaces.active().name}>
              {services.spaces.active().name}
            </span>
            <span class="mx-[7px] flex-none text-surface-muted opacity-60" aria-hidden="true">
              /
            </span>
          </Show>
          <span
            class="mr-1 min-w-0 flex-1 truncate font-medium"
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
            disabled={services.aiIndex.indexing()}
            onClick={() => void services.aiIndex.buildIndex(openNote()?.id)}
          >
            <Icon
              icon={RefreshCw}
              size={14}
              class={services.aiIndex.indexing() ? "spin" : undefined}
            />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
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
              services.chat.setClaudeFullscreen(!full());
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
            onClick={() => services.chat.setShowClaude(false)}
          >
            <Icon icon={X} size={14} />
          </Button>
        </header>

        <Show when={view() === "chats"}>
          <ChatList onOpen={returnToChat} />
        </Show>

        <div class="relative min-h-0 flex-1 group-data-[view=chats]/panel:hidden">
          <div
            class="scroll-on-move h-full overflow-y-auto overscroll-contain"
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
            <div
              class="box-border flex min-h-full flex-col gap-4 px-(--chat-gutter) pt-3 pb-[calc(var(--composer-h,120px)+16px)] data-[empty=true]:justify-center group-data-full/panel:mx-auto group-data-full/panel:w-full group-data-full/panel:max-w-[calc(var(--chat-w)+2*var(--chat-gutter))]"
              ref={log}
              data-empty={!messages().length}
            >
              <Show when={!messages().length}>
                <section class="flex flex-col gap-3.5" aria-label="Suggested prompts">
                  <h3 class="text-[17px] font-semibold tracking-[-0.01em] group-data-full/panel:text-center group-data-full/panel:text-[22px]">
                    {(() => {
                      const note = openNote();
                      return note
                        ? `What should we do with this ${
                            isKind(note, "canvas")
                              ? "canvas"
                              : isKind(note, "interactive")
                              ? "interactive note"
                              : "note"
                          }?`
                        : "What should we do in your library?";
                    })()}
                  </h3>
                  <Show
                    when={openNote()}
                    fallback={
                      <div class="flex gap-2.5 rounded-lg bg-surface-2 px-3 py-[11px] shadow-[0_0_0_0.5px_var(--border)]">
                        <span class="grid size-[26px] flex-none place-items-center rounded-sm bg-accent-soft text-accent" aria-hidden="true">
                          <Icon icon={Library} size={14} />
                        </span>
                        <div class="min-w-0 flex-1">
                          <div class="truncate font-[560]">
                            {services.notes.all().length} notes in {services.spaces.state().spaces.length}{" "}
                            {services.spaces.state().spaces.length === 1 ? "space" : "spaces"}
                          </div>
                          <div class="mt-0.5 line-clamp-3 text-[12.5px] leading-[1.45] text-surface-muted">
                            Find, create, open, tag, and organize your notes,
                            spaces, and settings with Claude, Antigravity, or
                            Codex.
                          </div>
                        </div>
                      </div>
                    }
                  >
                    {(note) => (
                      <div class="flex gap-2.5 rounded-lg bg-surface-2 px-3 py-[11px] shadow-[0_0_0_0.5px_var(--border)]" title={noteTitle(note())}>
                        <span class="grid size-[26px] flex-none place-items-center rounded-sm bg-accent-soft text-accent" aria-hidden="true">
                          <Icon
                            icon={
                              isKind(note(), "canvas")
                                ? PenLine
                                : isKind(note(), "interactive")
                                ? Blocks
                                : FileText
                            }
                            size={14}
                          />
                        </span>
                        <div class="min-w-0 flex-1">
                          <div class="truncate font-[560]">{noteTitle(note())}</div>
                          <div class="mt-0.5 line-clamp-3 text-[12.5px] leading-[1.45] text-surface-muted">
                            {noteDescription(note()) ??
                              "Ask the assistant to read, search, or edit your notes."}
                          </div>
                          <Show when={readTags(note()).length}>
                            <div class="mt-[7px] flex flex-wrap gap-1">
                              <For each={readTags(note()).slice(0, 6)}>
                                {(tag) => (
                                  <span class="rounded-full bg-field px-[7px] py-px text-[11.5px] text-surface-muted">
                                    #{tag}
                                  </span>
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>
                      </div>
                    )}
                  </Show>
                  <div class="flex flex-col gap-1 group-data-full/panel:grid group-data-full/panel:grid-cols-2 group-data-full/panel:gap-2 group-data-full/panel:max-[760px]:grid-cols-1">
                    <For each={suggestions()}>
                      {([icon, label, prompt, mode]) => (
                        <button
                          type="button"
                          class="flex h-8 cursor-default items-center gap-[9px] rounded-md px-[11px] text-left text-[13px] text-surface-fg [transition:background_120ms,translate_200ms_var(--ease-spring)] enabled:hover:translate-x-0.5 enabled:hover:bg-field disabled:opacity-45"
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
                      <div class="flex flex-col items-start gap-2" role="note">
                        <TurnActivity entry={entry} />
                        <div class="flex items-start gap-2 rounded-md bg-field px-[11px] py-2 text-[12.5px] leading-[1.45] text-surface-muted">
                          <Icon icon={TriangleAlert} size={13} />
                          <Markdown class="min-w-0" text={entry.text} />
                        </div>
                        <Show when={isLast(index()) && lastPrompt()}>
                          <Button
                            variant="outline"
                            size="xs"
                            class="ml-0.5"
                            disabled={!canSend()}
                            onClick={() => sendPrompt(lastPrompt()!.text)}
                          >
                            <Icon icon={RotateCcw} size={12} /> Retry
                          </Button>
                        </Show>
                      </div>
                    }
                  >
                    <div class={chatMessage} data-speaker={entry.role}>
                      <Show
                        when={entry.role === "You"}
                        fallback={
                          <>
                            <TurnActivity entry={entry} />
                            <Markdown text={entry.text} />
                            <div class="-mt-0.5 flex items-center gap-1 text-[11.5px] text-surface-muted opacity-75 transition-opacity duration-120 group-hover/msg:opacity-100 focus-within:opacity-100">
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
                                  class="ml-1"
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
                                <span class="[time+&]:before:mr-1 [time+&]:before:content-['·']">
                                  {(entry.tokens ?? 0).toLocaleString()} tokens
                                </span>
                              </Show>
                            </div>
                          </>
                        }
                      >
                        <div class="flex max-w-[80%] flex-col items-end gap-[5px] rounded-[16px] bg-[color-mix(in_srgb,var(--surface-fg)_7%,var(--surface))] px-3.5 py-[9px] leading-[1.5] wrap-anywhere whitespace-pre-wrap select-text group-data-full/panel:text-[15px]">
                          <For each={entry.attachmentNames}>
                            {(name) => (
                              <span class="inline-flex max-w-full items-center gap-1 rounded-full bg-field px-2 py-px text-[11.5px]">
                                <Icon icon={FileText} size={11} />
                                {name}
                              </span>
                            )}
                          </For>
                          <div class="self-stretch">{entry.text}</div>
                          </div>
                          <div class="-mt-1 flex max-w-[80%] items-center justify-end gap-1.5 text-[11.5px] text-surface-muted tabular-nums opacity-0 transition-opacity duration-200 group-hover/msg:opacity-100 focus-within:opacity-100">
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
                <div class={`${chatMessage} chat-live`} aria-live="polite">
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
              class="absolute bottom-[calc(var(--composer-h,120px)+6px)] left-1/2 inline-flex h-7 animate-[claude-pop_220ms_var(--ease-spring)] cursor-default items-center gap-[5px] rounded-full border border-border bg-surface-2/80 px-3 text-[12px] font-medium whitespace-nowrap text-surface-fg shadow-[0_6px_18px_-10px_rgb(0_0_0/45%)] backdrop-blur-[16px] backdrop-saturate-150 [translate:-50%_0] hover:bg-surface-2"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                stick = true;
                setAway(false);
                toEnd(true);
              }}
            >
              <Icon icon={ChevronDown} size={14} /> Scroll to end
              <Show when={running()}>
                <span class="text-surface-muted">· Working</span>
              </Show>
            </button>
          </Show>
        </div>

        <footer
          class="claude-footer pointer-events-none absolute inset-[auto_0_0] z-3 flex flex-none flex-col gap-2 px-2.5 pb-2.5 group-data-[view=chats]/panel:hidden *:pointer-events-auto group-data-full/panel:px-(--chat-gutter) group-data-full/panel:pb-4"
          ref={footer}
        >
          <span class="sr-only" role="status">
            {running()
              ? services.chat.stopping()
                ? "Stopping…"
                : "Claude is working."
              : copyError()
              ? "Could not copy the response."
              : copied() !== null
              ? "Response copied."
              : ""}
          </span>
          <Show when={unavailable()}>
            <p class="flex items-start gap-2 rounded-md bg-field px-[11px] py-2 text-[12.5px] leading-[1.45] text-surface-muted" role="status">
              {unavailable()}
            </p>
          </Show>
          <Show when={copyError()}>
            <p class="flex items-start gap-2 rounded-md bg-field px-[11px] py-2 text-[12.5px] leading-[1.45] text-surface-muted" aria-hidden="true">
              Could not copy the response.
            </p>
          </Show>
          <PromptInput
            inputRef={(element) => (input = element)}
            draft={draft()}
            onDraft={(text) => services.chat.setDraft(props.chatId, text)}
            onSend={send}
            onStop={() => services.chat.stop()}
            running={running()}
            stopping={services.chat.stopping()}
            blocked={unavailable() !== null}

            />
          <p class="hidden">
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
