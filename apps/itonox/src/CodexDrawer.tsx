import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Button, buttonVariants } from "./components/ui/button";
import { PromptInput } from "./components/ui/prompt-input";
import type { PromptSubmission } from "./components/ui/prompt-input";
import { Badge } from "./components/ui/badge";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "./components/ui/sidebar";
import { Bubble, BubbleContent } from "./components/ui/bubble";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "./components/ui/message";
import {
  MessageScroller,
  MessageScrollerProvider,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
} from "./components/ui/message-scroller";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./components/ui/collapsible";
import {
  AlertTriangle,
  ArrowDown,
  Asterisk,
  MessageSquarePlus,
  Brain,
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  Copy,
  FileText,
  ListChecks,
  ListTree,
  Loader2,
  PenLine,
  RefreshCw,
  RotateCcw,
  Search,
  Shapes,
  Sigma,
  Tags,
  Terminal,
  Wand2,
  Wrench,
  X,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { AgentStep, ChatMessage, Note } from "./notes";
import { noteDescription } from "./notes";

const emptyMessages: ChatMessage[] = [];

type Suggestion = readonly [LucideIcon, string, string];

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
      Wand2,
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

function stepIcon(step: AgentStep) {
  if (step.status === "running")
    return <Loader2 size={13} className="animate-spin" aria-hidden="true" />;
  if (step.status === "failed")
    return <AlertTriangle size={13} aria-hidden="true" />;
  const Icon =
    step.kind === "reasoning"
      ? Brain
      : step.kind === "plan"
      ? ListChecks
      : step.kind === "command"
      ? Terminal
      : step.kind === "error"
      ? AlertTriangle
      : Wrench;
  return <Icon size={13} aria-hidden="true" />;
}

function StepRow({ step }: { step: AgentStep }) {
  const [open, setOpen] = useState(false);
  const long = step.kind === "reasoning" && (step.detail?.length ?? 0) > 0;
  return (
    <li className="agent-step" data-status={step.status} data-kind={step.kind}>
      <div className="agent-step-row">
        <span className="agent-step-icon">{stepIcon(step)}</span>
        {long ? (
          <button
            type="button"
            className="agent-step-label"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {step.label}
            <ChevronRight size={12} aria-hidden="true" />
          </button>
        ) : (
          <span className="agent-step-label">{step.label}</span>
        )}
        {!long && step.detail && (
          <span className="agent-step-detail" title={step.detail}>
            {step.detail}
          </span>
        )}
      </div>
      {long && open && (
        <div className="agent-step-thought markdown-content">
          <Markdown remarkPlugins={[remarkGfm]}>{step.detail ?? ""}</Markdown>
        </div>
      )}
      {step.items && (
        <ul className="agent-plan">
          {step.items.map((todo, index) => (
            <li key={index} data-done={todo.completed}>
              {todo.completed ? (
                <CircleCheck size={12} aria-hidden="true" />
              ) : (
                <Circle size={12} aria-hidden="true" />
              )}
              {todo.text}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function StepList({ steps }: { steps: AgentStep[] }) {
  return (
    <ul className="agent-steps">
      {steps.map((step) => (
        <StepRow key={step.id} step={step} />
      ))}
    </ul>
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
  return parts.join("  ");
}

function ActivityRow({
  steps,
  elapsedMs,
  running = false,
  label,
}: {
  steps: AgentStep[];
  elapsedMs?: number;
  running?: boolean;
  label?: string;
}) {
  return (
    <Collapsible className="turn-activity" data-running={running}>
      <CollapsibleTrigger
        className="turn-activity-trigger"
        disabled={!steps.length}
      >
        {running && (
          <span className="claude-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        )}
        <span>{label ?? activityLabel(steps, elapsedMs)}</span>
        {!!steps.length && <ChevronRight size={14} aria-hidden="true" />}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <StepList steps={steps} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function TurnActivity({ entry }: { entry: ChatMessage }) {
  if (entry.elapsedMs === undefined) return null;
  const steps: AgentStep[] =
    entry.steps ??
    (entry.actions ?? []).map((label, index) => ({
      id: String(index),
      kind: "tool",
      label,
      status: "done",
    }));
  return <ActivityRow steps={steps} elapsedMs={entry.elapsedMs} />;
}

function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="markdown-content">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{ img: ({ alt }) => <span>{alt}</span> }}
      >
        {text}
      </Markdown>
    </div>
  );
}

export function CodexDrawer({
  note,
  draft,
  onDraft,
  onSend,
  onStop,
  onClose,
  onNewChat,
  onReindex,
  running,
  stopping,
  indexing = false,
  unavailableReason,
  live = null,
}: {
  note: Note;
  draft: string;
  onDraft: (value: string) => void;
  onSend: (submission: PromptSubmission) => void;
  onStop: () => void;
  onClose: () => void;
  onNewChat?: () => void;
  onReindex?: () => void;
  running: boolean;
  stopping: boolean;
  indexing?: boolean;
  unavailableReason: string | null;
  live?: { steps: AgentStep[]; text: string } | null;
}) {
  const messages = note.conversation?.messages ?? emptyMessages;
  const input = useRef<HTMLTextAreaElement>(null);
  const [clock, setClock] = useState(0);
  const lastEntry = messages.at(-1);
  const started = lastEntry?.role === "You" ? lastEntry.createdAt : undefined;
  const blocked = unavailableReason !== null;
  const [copied, setCopied] = useState<number | null>(null);
  const [copyError, setCopyError] = useState(false);
  const description = noteDescription(note);
  const lastPrompt = [...messages].reverse().find((m) => m.role === "You");
  const suggestions = [...kindSuggestions[note.kind], ...commonSuggestions];
  const firstPrompt = messages.find((m) => m.role === "You")?.text;
  const chatTitle = firstPrompt
    ? firstPrompt.replace(/\s+/g, " ").slice(0, 80)
    : note.title;

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!running || started === undefined) return;
    const tick = () => setClock(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [running, started]);

  const sendPrompt = (text: string) =>
    onSend({ text, attachments: [], effort: "" });
  const canSend = !blocked && !running;

  return (
    <Sidebar className="assistant" aria-label="Claude sidebar">
      <SidebarHeader className="claude-header">
        <div className="claude-brand">
          <Asterisk className="claude-spark" size={22} aria-hidden="true" />
          <h2>Claude</h2>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Close Claude"
            aria-label="Close Claude"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <div className="claude-titlebar">
          <span className="claude-title" title={chatTitle}>
            {chatTitle}
          </span>
          {onReindex && (
            <Button
              variant="ghost"
              size="icon-sm"
              title="Refresh AI summary and tags"
              aria-label="Refresh AI summary and tags"
              disabled={indexing}
              onClick={onReindex}
            >
              <RefreshCw className={indexing ? "animate-spin" : undefined} />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            title="New chat"
            aria-label="New chat"
            disabled={running || !messages.length || !onNewChat}
            onClick={() => {
              onNewChat?.();
              input.current?.focus({ preventScroll: true });
            }}
          >
            <MessageSquarePlus />
          </Button>
        </div>
      </SidebarHeader>
      <SidebarContent className="overflow-hidden">
        <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <MessageScroller className="chat-thread">
            <MessageScrollerViewport
              className="chat-viewport"
              aria-label="Conversation"
            >
              <MessageScrollerContent
                className="chat-log"
                data-empty={!messages.length}
              >
                {!messages.length && (
                  <section
                    className="codex-starters"
                    aria-label="Suggested prompts"
                  >
                    <h3>
                      What should we do with this{" "}
                      {note.kind === "canvas" ? "canvas" : "note"}?
                    </h3>
                    <div className="codex-context" title={note.title}>
                      <span className="codex-context-icon" aria-hidden="true">
                        {note.kind === "canvas" ? (
                          <PenLine size={14} />
                        ) : (
                          <FileText size={14} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{note.title}</div>
                        <div className="codex-context-description">
                          {description ??
                            "Claude can read, search, and edit your notes."}
                        </div>
                        {!!note.tags?.length && (
                          <div className="codex-context-tags">
                            {note.tags.slice(0, 6).map((tag) => (
                              <span key={tag}>#{tag}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="codex-suggestions">
                      {suggestions.map(([Icon, label, prompt]) => (
                        <Button
                          variant="outline"
                          className="codex-suggestion"
                          key={label}
                          disabled={!canSend}
                          title={prompt}
                          onClick={() => sendPrompt(prompt)}
                        >
                          <Icon aria-hidden="true" />
                          <span>{label}</span>
                        </Button>
                      ))}
                    </div>
                  </section>
                )}
                {messages.map((entry, index) => (
                  <MessageScrollerItem
                    key={index}
                    messageId={String(index)}
                    scrollAnchor={entry.role === "You"}
                  >
                    {entry.role === "Status" ? (
                      <div className="chat-notice" role="note">
                        <TurnActivity entry={entry} />
                        <div className="chat-status">
                          <AlertTriangle size={13} aria-hidden="true" />
                          <ChatMarkdown text={entry.text} />
                        </div>
                        {index === messages.length - 1 && lastPrompt && (
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={!canSend}
                            onClick={() => sendPrompt(lastPrompt.text)}
                          >
                            <RotateCcw /> Retry
                          </Button>
                        )}
                      </div>
                    ) : (
                      <Message
                        align={entry.role === "You" ? "end" : "start"}
                        className="chat-message"
                        data-speaker={entry.role}
                      >
                        <MessageContent className="min-w-0 gap-2">
                          {entry.role === "You" ? (
                            <Bubble variant="muted" align="end">
                              <BubbleContent className="whitespace-pre-wrap">
                                {entry.attachmentNames?.map(
                                  (name, attachmentIndex) => (
                                    <Badge
                                      className="chat-attachment"
                                      variant="secondary"
                                      key={attachmentIndex}
                                    >
                                      {name}
                                    </Badge>
                                  ),
                                )}
                                <div>{entry.text}</div>
                              </BubbleContent>
                            </Bubble>
                          ) : (
                            <>
                              <TurnActivity entry={entry} />
                              <ChatMarkdown text={entry.text} />
                              <MessageFooter className="chat-footer">
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  title="Copy response"
                                  aria-label={
                                    copied === index
                                      ? "Copied"
                                      : "Copy response"
                                  }
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(
                                        entry.text,
                                      );
                                      setCopied(index);
                                      setCopyError(false);
                                    } catch {
                                      setCopyError(true);
                                    }
                                  }}
                                >
                                  {copied === index ? <Check /> : <Copy />}
                                </Button>
                                {index === messages.length - 1 && lastPrompt && (
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    title="Regenerate"
                                    aria-label="Regenerate response"
                                    disabled={!canSend}
                                    onClick={() => sendPrompt(lastPrompt.text)}
                                  >
                                    <RotateCcw />
                                  </Button>
                                )}
                                {entry.createdAt !== undefined && (
                                  <time
                                    dateTime={new Date(
                                      entry.createdAt,
                                    ).toISOString()}
                                  >
                                    {new Date(
                                      entry.createdAt,
                                    ).toLocaleTimeString(undefined, {
                                      hour: "numeric",
                                      minute: "2-digit",
                                    })}
                                  </time>
                                )}
                                {entry.tokens !== undefined && (
                                  <span>
                                    {entry.tokens.toLocaleString()} tokens
                                  </span>
                                )}
                              </MessageFooter>
                            </>
                          )}
                        </MessageContent>
                      </Message>
                    )}
                  </MessageScrollerItem>
                ))}
                {running && (
                  <MessageScrollerItem messageId="live">
                    <div className="chat-message chat-live" aria-live="polite">
                      {live?.text && <ChatMarkdown text={live.text} />}
                      <ActivityRow
                        running
                        steps={live?.steps ?? []}
                        label={[
                          stopping
                            ? "Stopping…"
                            : live?.steps.at(-1)?.status === "running"
                            ? live.steps.at(-1)!.label + "…"
                            : live?.steps.length
                            ? activityLabel(live.steps)
                            : "Thinking…",
                          started !== undefined && clock >= started + 1000
                            ? formatDuration(clock - started)
                            : "",
                        ]
                          .filter(Boolean)
                          .join("  ")}
                      />
                    </div>
                  </MessageScrollerItem>
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton direction="end" size="sm">
              <ArrowDown size={13} aria-hidden="true" /> Latest
            </MessageScrollerButton>
          </MessageScroller>
        </MessageScrollerProvider>
      </SidebarContent>
      <SidebarFooter className="codex-footer">
        <span className="sr-only" role="status">
          {running
            ? stopping
              ? "Stopping…"
              : "Claude is working."
            : copyError
            ? "Could not copy the response."
            : copied !== null
            ? "Response copied."
            : ""}
        </span>
        {unavailableReason && (
          <p className="chat-status m-0" role="status">
            {unavailableReason}
          </p>
        )}
        {copyError && (
          <p className="chat-status m-0" aria-hidden="true">
            Could not copy the response.
          </p>
        )}
        <PromptInput
          inputRef={input}
          draft={draft}
          onDraft={onDraft}
          onSend={onSend}
          onStop={onStop}
          running={running}
          stopping={stopping}
          blocked={blocked}
        />
        <p className="claude-disclaimer">
          Claude is AI and can make mistakes. Please double-check responses.
        </p>
      </SidebarFooter>
    </Sidebar>
  );
}
