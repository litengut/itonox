/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, For, Show } from "solid-js";
import {
  FileText,
  MessageSquare,
  PenLine,
  Search,
  Shapes,
  Blocks,
  Trash2,
} from "lucide";
import { useApp } from "@itonox/core/context";
import type { Conversation } from "@itonox/agent/chat";
import { noteTitle, type Note } from "@itonox/core/notes";
import { Icon, type IconNode } from "@itonox/ui/Icon";
import { fullTime, relativeTime } from "@itonox/ui/time";

const kindIcons: Record<string, IconNode> = {
  markdown: FileText,
  canvas: Shapes,
  interactive: Blocks,
};

type Entry = {
  /** A saved chat's id, or `null` for the chat open in the panel. */
  id: string | null;
  title: string;
  updated: number;
  conversation: Conversation;
};

function titleOf(conversation: Conversation) {
  const first = conversation.messages.find((m) => m.role === "You")?.text;
  return first ? first.replace(/\s+/g, " ").trim().slice(0, 80) : "New chat";
}

/**
 * Every Claude chat, most recent first, with the notes each one touched.
 * Chats that touched the open note come first.
 */
export function ChatList(props: {
  onOpen: () => void;
  /** Focus the search field on mount (the popover list, not the rail). */
  autoFocus?: boolean;
}) {
  const app = useApp();
  const [query, setQuery] = createSignal("");
  const now = Date.now();

  const entries = createMemo<Entry[]>(() => {
    const current = app.chatConversation();
    const list: Entry[] = app.chatHistory().map((chat) => ({
      id: chat.id,
      title: chat.title,
      updated: chat.updated,
      conversation: chat.conversation,
    }));
    if (current?.messages.some((m) => m.role === "You"))
      list.push({
        id: null,
        title: titleOf(current),
        updated: current.messages.at(-1)?.createdAt ?? now,
        conversation: current,
      });
    const terms = query().toLowerCase().split(/\s+/).filter(Boolean);
    return list
      .filter(
        (entry) =>
          !terms.length ||
          terms.every((term) =>
            (
              entry.title +
              " " +
              entry.conversation.messages.map((m) => m.text).join(" ")
            )
              .toLowerCase()
              .includes(term),
          ),
      )
      .sort((a, b) => b.updated - a.updated);
  });

  const notesById = createMemo(
    () => new Map(app.notes().map((note) => [note.id, note])),
  );
  const notesOf = (entry: Entry) =>
    (entry.conversation.notes ?? [])
      .map((id) => notesById().get(id))
      .filter((note): note is Note => !!note);

  const openNote = () => app.activeNote();
  const onThisNote = createMemo(() => {
    const id = openNote()?.id;
    return id
      ? entries().filter((entry) => entry.conversation.notes?.includes(id))
      : [];
  });
  const others = createMemo(() => {
    const pinned = new Set(onThisNote());
    return entries().filter((entry) => !pinned.has(entry));
  });

  const busy = () => app.runningChat() !== null;
  const pick = (entry: Entry) => {
    if (entry.id !== null) {
      if (busy()) return;
      app.openSavedChat(entry.id);
    }
    props.onOpen();
  };

  const Row = (rowProps: { entry: Entry }) => {
    const entry = rowProps.entry;
    const touched = () => notesOf(entry);
    return (
      <li class="chat-list-item" data-current={entry.id === null}>
        <button
          type="button"
          class="chat-list-open"
          title={entry.title}
          disabled={entry.id !== null && busy()}
          onClick={() => pick(entry)}
        >
          <Icon icon={MessageSquare} size={13} class="chat-list-icon" />
          <span class="chat-list-title">{entry.title}</span>
          <Show
            when={entry.id !== null}
            fallback={<span class="chat-list-badge">Current</span>}
          >
            <time
              class="chat-list-time"
              datetime={new Date(entry.updated).toISOString()}
              title={fullTime(entry.updated)}
            >
              {relativeTime(entry.updated, now)}
            </time>
          </Show>
        </button>
        <Show when={entry.id !== null}>
          <button
            type="button"
            class="chat-list-delete"
            title="Delete chat"
            aria-label={`Delete chat “${entry.title}”`}
            onClick={() => app.deleteSavedChat(entry.id!)}
          >
            <Icon icon={Trash2} size={13} />
          </button>
        </Show>
        <Show when={touched().length}>
          <ul class="chat-list-notes" aria-label="Notes this chat touched">
            <For each={touched()}>
              {(note) => (
                <li>
                  <button
                    type="button"
                    class="chat-list-note"
                    data-open={note.id === openNote()?.id}
                    title={`Open “${noteTitle(note)}”`}
                    onClick={() => app.open(note.id)}
                  >
                    <Icon
                      icon={kindIcons[String(note.properties.kind)] ?? PenLine}
                      size={11}
                    />
                    <span>{noteTitle(note) || "Untitled"}</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </li>
    );
  };

  return (
    <div class="chat-list scroll-on-move" aria-label="All chats">
      <label class="model-picker-search chat-list-search">
        <Icon icon={Search} size={14} />
        <input
          ref={(el) => {
            if (props.autoFocus !== false)
              queueMicrotask(() => el.focus({ preventScroll: true }));
          }}
          value={query()}
          placeholder="Search chats…"
          aria-label="Search chats"
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            const first = onThisNote()[0] ?? others()[0];
            if (event.key === "Enter" && first) {
              event.preventDefault();
              pick(first);
            } else if (event.key === "Escape") {
              event.preventDefault();
              props.onOpen();
            }
          }}
        />
      </label>

      <Show when={onThisNote().length}>
        <section class="chat-list-section">
          <h3 title={openNote() ? noteTitle(openNote()!) : undefined}>
            On “{(openNote() && noteTitle(openNote()!)) || "Untitled"}”
          </h3>
          <ul>
            <For each={onThisNote()}>{(entry) => <Row entry={entry} />}</For>
          </ul>
        </section>
      </Show>

      <Show when={others().length}>
        <section class="chat-list-section">
          <h3>{onThisNote().length ? "Other chats" : "All chats"}</h3>
          <ul>
            <For each={others()}>{(entry) => <Row entry={entry} />}</For>
          </ul>
        </section>
      </Show>

      <Show when={!entries().length}>
        <p class="chat-list-empty">
          {query()
            ? "No matching chats."
            : "No chats yet. Chats you start are kept here."}
        </p>
      </Show>
    </div>
  );
}
