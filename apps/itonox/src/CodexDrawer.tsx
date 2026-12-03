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
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "./components/ui/empty";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./components/ui/collapsible";
import {
  ArrowDown,
  ArrowUp,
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
    "Summarize this note",
    "Read the current note and summarize its main points.",
  ],
  [
    "Suggest next steps",
    "Read the current note and suggest practical next steps.",
  ],
];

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
  blocked,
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
  blocked: boolean;
  activity: string | null;
}) {
  const messages = note.conversation?.messages ?? emptyMessages;
  const input = useRef<HTMLTextAreaElement>(null);
  const [clock, setClock] = useState(0);
  const started = messages.at(-1)?.createdAt;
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
      <SidebarHeader className="shrink-0 gap-1 border-b border-sidebar-border px-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 flex items-center gap-2 text-sm font-medium">
            <Sparkles className="size-4" aria-hidden="true" />
            Codex
          </h2>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close Codex"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <div
          className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
          title={note.title}
        >
          <span className="flex shrink-0" aria-hidden="true">
            {contextIcon}
          </span>
          <span className="flex-1 truncate">{note.title}</span>
          <Badge variant="secondary">
            {note.kind === "canvas" ? "Canvas" : "Markdown"}
          </Badge>
        </div>
      </SidebarHeader>
      <SidebarContent className="overflow-hidden">
        <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <MessageScroller className="chat-thread">
            <MessageScrollerViewport
              className="chat-viewport"
              aria-label="Conversation"
            >
              <MessageScrollerContent className="chat-log">
                {!messages.length && (
                  <Empty className="p-0 md:p-0">
                    <EmptyHeader>
                      <EmptyTitle>Work with this note</EmptyTitle>
                      <EmptyDescription>
                        Ask Codex to read, revise, or add to the open note.
                      </EmptyDescription>
                    </EmptyHeader>
                    <div className="suggestions">
                      {suggestions.map(([label, prompt]) => (
                        <Button
                          variant="outline"
                          className="justify-between"
                          key={label}
                          type="button"
                          disabled={blocked || running}
                          onClick={() => {
                            onDraft(prompt);
                            input.current?.focus();
                          }}
                        >
                          {label}
                          <ArrowUp size={13} aria-hidden="true" />
                        </Button>
                      ))}
                    </div>
                  </Empty>
                )}
                {messages.map((entry, index) => (
                  <MessageScrollerItem
                    key={index}
                    messageId={String(index)}
                    scrollAnchor={entry.role === "You"}
                  >
                    {entry.role === "Status" ? (
                      <div>
                        <TurnActivity entry={entry} />
                        <p className="chat-status">{entry.text}</p>
                      </div>
                    ) : (
                      <Message
                        align={entry.role === "You" ? "end" : "start"}
                        className="chat-message"
                      >
                        <MessageContent className="gap-1">
                          {entry.role === "You" ? (
                            <Bubble variant="muted" align="end">
                              <BubbleContent className="whitespace-pre-wrap">
                                {entry.attachmentNames?.map(
                                  (name, attachmentIndex) => (
                                    <Badge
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
                {copyError && (
                  <p className="chat-status" role="status">
                    Could not copy the response.
                  </p>
                )}
                {running && (
                  <div className="turn-activity">
                    <div className="chat-progress" role="status">
                      {stopping ? "Stopping…" : "Working…"}
                      {started !== undefined && clock >= started + 1000 && (
                        <time aria-hidden="true">
                          {formatDuration(clock - started)}
                        </time>
                      )}
                    </div>
                    {activity && (
                      <div className="chat-tool">
                        <Terminal size={12} aria-hidden="true" />
                        {activity}
                      </div>
                    )}
                  </div>
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton direction="end" size="sm">
              <ArrowDown size={13} aria-hidden="true" /> Latest
            </MessageScrollerButton>
          </MessageScroller>
        </MessageScrollerProvider>
      </SidebarContent>
      <SidebarFooter className="shrink-0 border-t border-sidebar-border p-3">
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
