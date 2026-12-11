/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, For, Show } from "solid-js";
import { History, MessageSquare, Search, Trash2 } from "lucide";
import { useApp } from "../app/context";
import { buttonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/Popover";
import { fullTime, relativeTime } from "../views/time";

/** The header button that lists earlier Claude chats to reopen or delete. */
export function ChatHistory(props: { disabled?: boolean; onOpened?: () => void }) {
  const app = useApp();
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [now, setNow] = createSignal(Date.now());

  const shown = createMemo(() => {
    const terms = query().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return app.chatHistory();
    return app.chatHistory().filter((chat) => {
      const text = (
        chat.title +
        " " +
        chat.conversation.messages.map((m) => m.text).join(" ")
      ).toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  });

  const pick = (id: string) => {
    app.openSavedChat(id);
    setOpen(false);
    props.onOpened?.();
  };

  return (
    <Popover
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          setQuery("");
          setNow(Date.now());
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger
        class={buttonClass("ghost", "icon-sm", "chat-history-trigger")}
        title="Chat history"
        aria-label="Chat history"
        disabled={props.disabled}
      >
        <Icon icon={History} size={14} />
      </PopoverTrigger>
      <PopoverContent
        class="chat-history-panel"
        side="bottom"
        align="end"
        sideOffset={6}
        aria-label="Chat history"
      >
        <label class="model-picker-search">
          <Icon icon={Search} size={14} />
          <input
            ref={(el) => queueMicrotask(() => el.focus({ preventScroll: true }))}
            value={query()}
            placeholder="Search chats…"
            aria-label="Search chats"
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              const first = shown()[0];
              if (event.key === "Enter" && first) {
                event.preventDefault();
                pick(first.id);
              }
            }}
          />
        </label>
        <ul class="chat-history-list scroll-on-move" aria-label="Earlier chats">
          <For each={shown()}>
            {(chat) => (
              <li class="chat-history-item">
                <button
                  type="button"
                  class="chat-history-open"
                  title={chat.title}
                  onClick={() => pick(chat.id)}
                >
                  <Icon icon={MessageSquare} size={13} class="chat-history-icon" />
                  <span class="chat-history-title">{chat.title}</span>
                  <time
                    class="chat-history-time"
                    datetime={new Date(chat.updated).toISOString()}
                    title={fullTime(chat.updated)}
                  >
                    {relativeTime(chat.updated, now())}
                  </time>
                </button>
                <button
                  type="button"
                  class="chat-history-delete"
                  title="Delete chat"
                  aria-label={`Delete chat “${chat.title}”`}
                  onClick={() => app.deleteSavedChat(chat.id)}
                >
                  <Icon icon={Trash2} size={13} />
                </button>
              </li>
            )}
          </For>
        </ul>
        <Show when={!shown().length}>
          <div class="model-picker-empty">
            {app.chatHistory().length
              ? "No matching chats"
              : "No earlier chats yet. Starting a new chat saves this one here."}
          </div>
        </Show>
      </PopoverContent>
    </Popover>
  );
}
