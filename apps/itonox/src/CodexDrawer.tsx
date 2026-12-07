import { useEffect, useRef, useState } from "react";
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
  ArrowDown,
  ArrowUpLeft,
  ListChecks,
  ListTree,
  ChevronRight,
  Check,
  Copy,
  FileText,
  PenLine,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ChatMessage, Note } from "./notes";

const emptyMessages: NonNullable<Note["conversation"]>["messages"] = [];
const suggestions = [
  [
    ListTree,
    "Summarize this note",
    "Read the current note and summarize its main points.",
  ],
  [
    ListChecks,
    "Suggest next steps",
    "Read the current note and suggest practical next steps.",
  ],
] as const;

function formatDuration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 1) return "less than 1s";
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

function TurnActivity({ entry }: { entry: ChatMessage }) {
  if (entry.elapsedMs === undefined) return null;
  const label = `Worked for ${formatDuration(entry.elapsedMs)}`;
  return entry.actions?.length ? (
    <Collapsible className="turn-activity">
      <CollapsibleTrigger
        className={buttonVariants({ variant: "ghost", size: "xs" })}
      >
        <ChevronRight size={13} aria-hidden="true" />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul>
          {entry.actions.map((action, index) => (
            <li key={index}>
              <Terminal size={12} aria-hidden="true" />
              {action}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  ) : (
    <div className="turn-activity">{label}</div>
  );
}

export function CodexDrawer({
  note,
  draft,
  onDraft,
  onSend,
  onStop,
  onClose,
  running,
  stopping,
  unavailableReason,
  activity,
}: {
  note: Note;
  draft: string;
  onDraft: (value: string) => void;
  onSend: (submission: PromptSubmission) => void;
  onStop: () => void;
  onClose: () => void;
  running: boolean;
  stopping: boolean;
  unavailableReason: string | null;
  activity: string | null;
}) {
  const messages = note.conversation?.messages ?? emptyMessages;
  const input = useRef<HTMLTextAreaElement>(null);
  const [clock, setClock] = useState(0);
  const lastEntry = messages.at(-1);
  const started = lastEntry?.role === "You" ? lastEntry.createdAt : undefined;
  const blocked = unavailableReason !== null;
  const [copied, setCopied] = useState<number | null>(null);
  const [copyError, setCopyError] = useState(false);
  const contextIcon =
    note.kind === "canvas" ? <PenLine size={14} /> : <FileText size={14} />;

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

  return (
    <Sidebar className="assistant" aria-label="Codex sidebar">
      <SidebarHeader className="codex-header">
        <div className="codex-heading">
          <h2>
            <span className="codex-mark">
              <Sparkles size={16} aria-hidden="true" />
            </span>
            Codex
          </h2>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Close Codex"
            aria-label="Close Codex"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <div className="codex-context" title={note.title}>
          <span className="codex-context-icon" aria-hidden="true">
            {contextIcon}
          </span>
          <div className="min-w-0">
            <div className="truncate font-medium">{note.title}</div>
            <div className="text-xs text-muted-foreground">
              {note.kind === "canvas" ? "Current canvas" : "Current note"}
            </div>
          </div>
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
                    <h3>What are you working on?</h3>
                    <p>
                      Ask a question or start with a prompt for the open note.
                    </p>
                    <div className="codex-suggestions">
                      {suggestions.map(([Icon, label, prompt]) => (
                        <Button
                          variant="outline"
                          className="codex-suggestion"
                          key={label}
                          disabled={blocked || running}
                          onClick={() => {
                            const existing = draft.trimEnd();
                            const isSuggestion = suggestions.some(
                              ([, , text]) => text === existing,
                            );
                            if (
                              existing !== prompt &&
                              !existing.endsWith(`\n\n${prompt}`)
                            ) {
                              onDraft(
                                existing && !isSuggestion
                                  ? `${existing}\n\n${prompt}`
                                  : prompt,
                              );
                            }
                            input.current?.focus({ preventScroll: true });
                          }}
                        >
                          <Icon aria-hidden="true" />
                          <span>{label}</span>
                          <ArrowUpLeft aria-hidden="true" />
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
                      <div className="chat-notice">
                        <TurnActivity entry={entry} />
                        <p className="chat-status">{entry.text}</p>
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
                              <span className="chat-speaker">Codex</span>
                              <TurnActivity entry={entry} />
                              <div className="markdown-content">
                                <Markdown
                                  remarkPlugins={[remarkGfm]}
                                  components={{
                                    img: ({ alt }) => <span>{alt}</span>,
                                  }}
                                >
                                  {entry.text}
                                </Markdown>
                              </div>
                              <MessageFooter className="gap-1 px-0 text-muted-foreground [&_time]:tabular-nums">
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
                                  {copied === index ? (
                                    <Check size={14} />
                                  ) : (
                                    <Copy size={14} />
                                  )}
                                </Button>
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
                              </MessageFooter>
                            </>
                          )}
                        </MessageContent>
                      </Message>
                    )}
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton direction="end" size="sm">
              <ArrowDown size={13} aria-hidden="true" /> Latest
            </MessageScrollerButton>
          </MessageScroller>
        </MessageScrollerProvider>
      </SidebarContent>
      <SidebarFooter className="codex-footer">
        {running && (
          <div className="codex-run">
            <div className="chat-progress">
              <span className="codex-run-dot" aria-hidden="true" />
              <span role="status">{stopping ? "Stopping…" : "Working…"}</span>
              {started !== undefined && clock >= started + 1000 && (
                <time aria-hidden="true">
                  {formatDuration(clock - started)}
                </time>
              )}
            </div>
            {activity && (
              <div className="chat-tool">
                <Terminal size={12} aria-hidden="true" />
                <span title={activity}>{activity}</span>
              </div>
            )}
          </div>
        )}
        {unavailableReason && (
          <p className="chat-status m-0" role="status">
            {unavailableReason}
          </p>
        )}
        <span className="sr-only" role="status">
          {copyError
            ? "Could not copy the response."
            : copied !== null
            ? "Response copied."
            : ""}
        </span>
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
      </SidebarFooter>
    </Sidebar>
  );
}
