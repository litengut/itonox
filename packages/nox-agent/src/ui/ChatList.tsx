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
import type { Conversation } from "@nox/agent/chat";
import { noteTitle, type Note } from "@nox/core/notes";
import { Icon, type IconNode } from "@nox/ui/Icon";
import { fullTime, relativeTime } from "@nox/ui/time";
import { pickerSearch, pickerSearchInput } from "./styles";
import { useServices } from "@nox/core/extensions";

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
const section = "[&+&]:mt-2.5";
const sectionTitle =
  "truncate px-2 pt-1.5 pb-1 text-[11px] font-[560] tracking-[0.04em] text-surface-muted uppercase";

export function ChatList(props: {
  onOpen: () => void;
  /** Focus the search field on mount (the popover list, not the rail). */
  autoFocus?: boolean;
}) {
  const services = useServices();
  const [query, setQuery] = createSignal("");
  const now = Date.now();

  const entries = createMemo<Entry[]>(() => {
    const current = services.chat.chatConversation();
    const list: Entry[] = services.chat.chatHistory().map((chat) => ({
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
    () => new Map(services.notes.all().map((note) => [note.id, note])),
  );
  const notesOf = (entry: Entry) =>
    (entry.conversation.notes ?? [])
      .map((id) => notesById().get(id))
      .filter((note): note is Note => !!note);

  const openNote = () => services.spaces.activeNote();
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

  const busy = () => services.chat.runningChat() !== null;
  const pick = (entry: Entry) => {
    if (entry.id !== null) {
      if (busy()) return;
      services.chat.openSavedChat(entry.id);
    }
    props.onOpen();
  };

  const Row = (rowProps: { entry: Entry }) => {
    const entry = rowProps.entry;
    const touched = () => notesOf(entry);
    return (
      <li
        class="group/row grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-sm p-0.5 focus-within:bg-hover hover:bg-hover"
        data-current={entry.id === null}>
        <button
          type="button"
          class="flex min-h-7 min-w-0 cursor-default items-center gap-[7px] rounded-sm px-1.5 text-left text-[12.5px] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--accent)] disabled:opacity-50"
          title={entry.title}
          disabled={entry.id !== null && busy()}
          onClick={() => pick(entry)}
        >
          <Icon icon={MessageSquare} size={13} class="flex-none text-accent" />
          <span class="min-w-0 flex-1 truncate group-data-[current=true]/row:font-[560]">{entry.title}</span>
          <Show
            when={entry.id !== null}
            fallback={<span class="flex-none rounded-full bg-accent px-1.5 text-[10.5px] text-accent-fg">Current</span>}
          >
            <time
              class="flex-none text-[11px] text-surface-muted"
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
            class="flex size-6 cursor-default items-center justify-center rounded-sm text-surface-muted opacity-0 outline-none group-hover/row:opacity-100 hover:bg-danger-soft hover:text-danger focus-visible:bg-danger-soft focus-visible:text-danger focus-visible:opacity-100"
            title="Delete chat"
            aria-label={`Delete chat “${entry.title}”`}
            onClick={() => services.chat.deleteSavedChat(entry.id!)}
          >
            <Icon icon={Trash2} size={13} />
          </button>
        </Show>
        <Show when={touched().length}>
          <ul
            class="col-span-full flex flex-wrap gap-1 pr-1.5 pb-[5px] pl-[26px]" aria-label="Notes this chat touched">
            <For each={touched()}>
              {(note) => (
                <li>
                  <button
                    type="button"
                    class="flex h-5 max-w-[180px] cursor-default items-center gap-1 rounded-full bg-field px-[7px] text-[11px] text-surface-muted outline-none hover:bg-field-hover hover:text-surface-fg focus-visible:bg-field-hover focus-visible:text-surface-fg data-[open=true]:bg-accent/18 data-[open=true]:text-surface-fg"
                    data-open={note.id === openNote()?.id}
                    title={`Open “${noteTitle(note)}”`}
                    onClick={() => services.spaces.open({ type: "note", id: note.id })}
                  >
                    <Icon
                      icon={kindIcons[String(note.properties.kind)] ?? PenLine}
                      size={11}
                    />
                    <span class="truncate">{noteTitle(note) || "Untitled"}</span>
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
    <div
      class="scroll-on-move min-h-0 flex-1 overflow-y-auto px-2 pt-2.5 pb-4"
      aria-label="All chats"
    >
      <label class={`${pickerSearch} mx-0.5`}>
        <Icon icon={Search} size={14} />
        <input
          class={pickerSearchInput}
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
        <section class={section}>
          <h3
            class={sectionTitle}
            title={openNote() ? noteTitle(openNote()!) : undefined}>
            On “{(openNote() && noteTitle(openNote()!)) || "Untitled"}”
          </h3>
          <ul>
            <For each={onThisNote()}>{(entry) => <Row entry={entry} />}</For>
          </ul>
        </section>
      </Show>

      <Show when={others().length}>
        <section class={section}>
          <h3 class={sectionTitle}>{onThisNote().length ? "Other chats" : "All chats"}</h3>
          <ul>
            <For each={others()}>{(entry) => <Row entry={entry} />}</For>
          </ul>
        </section>
      </Show>

      <Show when={!entries().length}>
        <p class="mx-2 my-4 text-[12.5px] text-surface-muted">
          {query()
            ? "No matching chats."
            : "No chats yet. Chats you start are kept here."}
        </p>
      </Show>
    </div>
  );
}
