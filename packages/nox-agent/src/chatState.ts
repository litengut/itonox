import { createEffect, createMemo, createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import type { AgentEvent, ToolCall } from "@nox/ai/types";
import { promptModels } from "@nox/ai/models";
import { nox } from "@nox/core/bridge";
import type { CommandService } from "@nox/core/commands";
import type { AgentTurn } from "@nox/core/commands/types";
import { noteDateKey, noteTitle, type Note } from "@nox/core/notes";
import { prop } from "@nox/core/properties";
import { readPreference, writePreference } from "@nox/core/preferences";
import type { SettingsSection } from "@nox/core/settingsSections";
import { parseTabKey, spaceTabKeys, type Space, type TabKey } from "@nox/core/spaces";
import { readTags } from "@nox/query/tags";
import { readableError } from "@nox/ui/errors";
import { agentToolSpecs, callAgentTool, currentAgentTools } from "./bridge";
import {
  activityTabKey,
  claudeTabKey,
  libraryChatId,
  type ChatMessage,
  type Conversation,
} from "./chat";
import { parseConversation, parseSavedChats } from "./savedPreferences";
import { loadModel } from "./ui/modelSettings";
import type { IndexLogEntry, LiveTurn, PromptSubmission, SavedChat } from "./ui/types";

const libraryChatKey = "claudeLibraryChat";
const chatHistoryKey = "claudeChatHistory";
const chatHistoryLimit = 50;

/** What the chat needs from the app: a small, explicit surface instead of the store. */
export type ChatHost = {
  /** The current notes, always up to date (not the signal). */
  latestNotes: () => Note[];
  /** The open note's ID, always up to date. */
  activeNoteId: () => string | null;
  /** The active space, always up to date. */
  activeSpace: () => Space;
  /** The shown tab (reactive). */
  active: Accessor<TabKey | null>;
  settingsOpen: Accessor<boolean>;
  settingsSection: Accessor<SettingsSection>;
  filter: Accessor<string>;
  /** Writes a pending canvas edit into its note. */
  flushCanvas: () => void;
  open: (id: string | null, element?: string, keep?: boolean) => void;
  closeTab: (key: TabKey) => void;
  /** The command service, which is created after the chat. */
  commands: () => CommandService;
  /** The context for tools run on behalf of chat `chatId`; undefined while the agent extension is off. */
  turn: (chatId: string) => AgentTurn | undefined;
  logIndex: (entry: Omit<IndexLogEntry, "id">) => void;
};

export function applyAgentEvent(turn: LiveTurn, event: AgentEvent): LiveTurn {
  if (event.chatId !== turn.chatId) return turn;
  if (event.text !== undefined) return { ...turn, text: event.text };
  const step = event.step;
  if (!step) return turn;
  const index = turn.steps.findIndex((item) => item.id === step.id);
  const steps =
    index < 0
      ? [...turn.steps, step]
      : turn.steps.map((item, i) => (i === index ? step : item));
  return { ...turn, steps };
}

/**
 * The Claude chat: the library conversation, its drafts, the live turn, the
 * saved history and the docked/full screen panel. Create it inside the store's
 * owner (it creates an effect).
 */
export function createChat(host: ChatHost) {
  // Plain mirrors: signal writes apply after a flush; handlers read these.
  let runningNow: string | null = null;
  let liveTurnNow: LiveTurn | null = null;
  let libraryChatNow = parseConversation(readPreference(libraryChatKey));
  let chatHistoryNow = parseSavedChats(readPreference(chatHistoryKey));
  /** Work a tool asked for that must wait until Claude's turn ends. */
  let afterTurn: (() => void)[] = [];

  // Whether Claude is docked beside the notes. Full screen is the Claude tab.
  const [claudeDocked, setClaudeDocked] = createSignal(false);
  const [drafts, setDrafts] = createSignal<Record<string, string>>({});
  const [runningChat, setRunningChat] = createSignal<string | null>(null);
  const [libraryChat, setLibraryChatSignal] = createSignal<
    Conversation | undefined
  >(libraryChatNow);
  const [chatHistory, setChatHistorySignal] =
    createSignal<SavedChat[]>(chatHistoryNow);
  const [liveTurn, setLiveTurnSignal] = createSignal<LiveTurn | null>(null);
  const [stopping, setStopping] = createSignal(false);

  // Full-screen Claude is a tab: showing it shows the chat full screen.
  const claudeFullscreen = createMemo(
    () => host.active() === claudeTabKey && !host.settingsOpen(),
  );
  const showClaude = createMemo(() => claudeFullscreen() || claudeDocked());
  const setShowClaude = (show: boolean) => {
    // Hiding Claude in full screen closes its tab.
    if (!show && claudeFullscreen()) host.closeTab(claudeTabKey);
    setClaudeDocked(show);
  };
  const setClaudeFullscreen = (full: boolean) => {
    if (full) {
      host.open(claudeTabKey, undefined, true);
      return;
    }
    // Leaving full screen docks the chat beside the notes again.
    if (host.activeSpace().active === claudeTabKey) host.closeTab(claudeTabKey);
    setClaudeDocked(true);
  };
  // Claude opening a note mid-reply leaves its tab; dock it to keep the
  // reply in view.
  let lastActive: TabKey | null = null;
  createEffect(
    () => host.active(),
    (id) => {
      const left = lastActive === claudeTabKey && id !== claudeTabKey;
      lastActive = id;
      if (left && runningChat() !== null) setClaudeDocked(true);
    },
  );
  /** Tab title of the Claude tab: the chat's first prompt. */
  const claudeTabTitle = createMemo(() => {
    const first = libraryChat()
      ?.messages.find((message) => message.role === "You")
      ?.text.replace(/\s+/g, " ")
      .trim();
    return first ? first.slice(0, 80) : undefined;
  });

  function writeLiveTurn(turn: LiveTurn | null) {
    liveTurnNow = turn;
    setLiveTurnSignal(turn);
  }
  function writeRunning(id: string | null) {
    runningNow = id;
    setRunningChat(id);
  }
  const setDraft = (chatId: string, text: string) =>
    setDrafts((old) => ({ ...old, [chatId]: text }));

  /** The Claude sidebar keeps one independent chat across all notes. */
  const chatId = () => libraryChatId;
  const chatConversation = createMemo(() => libraryChat());
  const conversationNow = (id: string) =>
    id === libraryChatId ? libraryChatNow : undefined;

  function writeConversation(
    id: string,
    change: (
      conversation: Conversation | undefined,
    ) => Conversation | undefined,
  ) {
    if (id !== libraryChatId) return;
    const next = change(libraryChatNow);
    libraryChatNow = next && {
      ...next,
      // Preferences hold the library chat; keep the file small.
      messages: next.messages.slice(-200),
    };
    setLibraryChatSignal(libraryChatNow);
    writePreference(libraryChatKey, libraryChatNow);
  }

  function appendChat(id: string, entry: ChatMessage, threadId?: string) {
    writeConversation(id, (conversation) => ({
      threadId: threadId ?? conversation?.threadId,
      messages: [
        ...(conversation?.messages ?? []),
        { createdAt: Date.now(), ...entry },
      ],
    }));
  }

  function writeChatHistory(list: SavedChat[]) {
    chatHistoryNow = [...list]
      .sort((a, b) => b.updated - a.updated)
      .slice(0, chatHistoryLimit);
    setChatHistorySignal(chatHistoryNow);
    writePreference(
      chatHistoryKey,
      chatHistoryNow.length ? chatHistoryNow : undefined,
    );
  }

  /** Move the library chat into the history, if it has anything to keep. */
  function archiveLibraryChat() {
    const conversation = libraryChatNow;
    const first = conversation?.messages.find((m) => m.role === "You");
    if (!conversation || !first) return;
    const last = conversation.messages.at(-1);
    writeChatHistory([
      {
        id: crypto.randomUUID(),
        title: first.text.replace(/\s+/g, " ").trim().slice(0, 80),
        updated: last?.createdAt ?? first.createdAt ?? Date.now(),
        conversation,
      },
      ...chatHistoryNow,
    ]);
  }

  /** Record that the running chat touched a note. */
  function touchChatNote(noteId: string) {
    const id = runningNow;
    const ref = parseTabKey(noteId);
    if (id === null || ref?.type === "page") return;
    const realId = ref?.type === "note" ? ref.id : noteId;
    if (conversationNow(id)?.notes?.includes(realId)) return;
    writeConversation(
      id,
      (conversation) =>
        conversation && {
          ...conversation,
          notes: [...(conversation.notes ?? []), realId],
        },
    );
  }

  function newChat(id: string) {
    if (runningNow === id) return;
    if (id === libraryChatId) archiveLibraryChat();
    writeConversation(id, () => undefined);
  }

  function openSavedChat(savedId: string) {
    if (runningNow !== null) return;
    const saved = chatHistoryNow.find((item) => item.id === savedId);
    if (!saved) return;
    archiveLibraryChat();
    writeChatHistory(chatHistoryNow.filter((item) => item.id !== savedId));
    writeConversation(libraryChatId, () => saved.conversation);
    setShowClaude(true);
  }

  function deleteSavedChat(savedId: string) {
    writeChatHistory(chatHistoryNow.filter((item) => item.id !== savedId));
  }

  /** Snapshot the target before tools can change the active tab. */
  function describeContext() {
    const notesNow = host.latestNotes();
    const space = host.activeSpace();
    const shown = space.active;
    const shownRef = parseTabKey(shown);
    const note =
      shownRef?.type === "note"
        ? notesNow.find((item) => item.id === shownRef.id)
        : undefined;
    const view = host.settingsOpen()
      ? "settings"
      : shown === activityTabKey
      ? "activity"
      : shown === claudeTabKey
      ? "chat"
      : shownRef?.type === "page"
      ? shownRef.id
      : note
      ? "note"
      : "all_notes";
    return JSON.stringify({
      localDate: noteDateKey(Date.now()),
      view,
      settingsSection: view === "settings" ? host.settingsSection() : undefined,
      filter: view === "all_notes" ? host.filter() : undefined,
      openNote: note
        ? {
            id: note.id,
            kind: prop(note, "kind"),
            title: noteTitle(note),
            tags: readTags(note),
          }
        : null,
      activeSpace: {
        id: space.id,
        name: space.name,
        openTabs: spaceTabKeys(space).length,
      },
      noteCount: notesNow.length,
    });
  }

  async function send({ text, attachments, effort, model }: PromptSubmission) {
    host.flushCanvas();
    const prompt = text.trim();
    if (!prompt || runningNow !== null) return;
    const id = chatId();
    const openNote = host.latestNotes().find((item) => item.id === host.activeNoteId());
    const started = Date.now();
    const metadata = () => {
      const steps = liveTurnNow?.steps ?? [];
      return {
        elapsedMs: Date.now() - started,
        steps: steps.length ? steps : undefined,
      };
    };
    setDraft(id, "");
    writeRunning(id);
    writeLiveTurn({ chatId: id, steps: [], text: "" });
    const threadId = conversationNow(id)?.threadId;
    appendChat(id, {
      role: "You",
      text: prompt,
      createdAt: started,
      attachmentNames: attachments.length
        ? attachments.map(({ name }) => name)
        : undefined,
    });
    if (openNote) touchChatNote(openNote.id);
    const chosen = model ?? loadModel();
    const logChat = (extra: Partial<IndexLogEntry>) =>
      host.logIndex({
        kind: "chat",
        at: started,
        auto: false,
        model:
          promptModels.find(({ value }) => value === chosen)?.label ?? chosen,
        durationMs: Date.now() - started,
        prompt: prompt.length > 160 ? prompt.slice(0, 157) + "…" : prompt,
        actions: liveTurnNow?.steps.filter((s) => s.kind === "tool").length,
        notes: openNote
          ? [{ id: openNote.id, title: noteTitle(openNote), added: [] }]
          : [],
        ...extra,
      });
    try {
      const result = await nox.agent({
        prompt,
        attachments,
        effort,
        model: chosen,
        chatId: id,
        context: describeContext(),
        threadId,
        tools: agentToolSpecs(currentAgentTools(host.commands())),
      });
      logChat(
        "stopped" in result
          ? { stopped: true }
          : {
              tokens: result.usage
                ? result.usage.input + result.usage.output
                : undefined,
              actions: result.steps.filter((s) => s.kind === "tool").length,
            },
      );
      if ("stopped" in result)
        appendChat(id, {
          role: "Status",
          text: liveTurnNow?.text
            ? liveTurnNow.text + "\n\n_Stopped._"
            : "Request stopped.",
          ...metadata(),
        });
      else
        appendChat(
          id,
          {
            role: "Codex",
            text: result.text || "Done.",
            ...metadata(),
            steps: result.steps.length ? result.steps : metadata().steps,
            tokens: result.usage
              ? result.usage.input + result.usage.output
              : undefined,
          },
          result.threadId,
        );
    } catch (error) {
      logChat({ error: readableError(error) });
      appendChat(id, {
        role: "Status",
        ...metadata(),
        text: readableError(error),
      });
    } finally {
      writeRunning(null);
      writeLiveTurn(null);
      setStopping(false);
      const tasks = afterTurn;
      afterTurn = [];
      for (const task of tasks) task();
    }
  }

  function stop() {
    setStopping(true);
    nox.stopAgent();
  }

  /** Listens for the agent's progress and tool calls; call it once the app is up. Returns the unsubscribe. */
  function subscribe() {
    const unsubscribeEvents = nox.onAgentEvent((event) => {
      if (liveTurnNow) writeLiveTurn(applyAgentEvent(liveTurnNow, event));
    });
    const unsubscribeTools = nox.onTool((call: ToolCall) => {
      Promise.resolve()
        .then(() => {
          const turn = host.turn(call.chatId);
          if (!turn) throw new Error("The assistant is not available.");
          return callAgentTool(host.commands(), turn, call.name, call.args);
        })
        .then(
          (result) =>
            nox.reply({ id: call.id, result: result ?? { ok: true } }),
          (error) => nox.reply({ id: call.id, error: readableError(error) }),
        );
    });
    return () => {
      unsubscribeEvents();
      unsubscribeTools();
    };
  }

  return {
    claudeDocked,
    setClaudeDocked,
    drafts,
    setDrafts,
    setDraft,
    claudeFullscreen,
    showClaude,
    setShowClaude,
    setClaudeFullscreen,
    claudeTabTitle,
    chatId,
    chatConversation,
    openLibraryChat: () => {
      setShowClaude(true);
    },
    runningChat,
    liveTurn,
    stopping,
    send,
    stop,
    newChat,
    chatHistory,
    openSavedChat,
    deleteSavedChat,
    /** The running chat's ID, always up to date. */
    running: () => runningNow,
    /** Runs `task` once Claude's turn ends. */
    afterTurn: (task: () => void) => {
      afterTurn.push(task);
    },
    touchNote: touchChatNote,
    /** Sends `text` as a prompt, without attachments and with the default effort. */
    prompt: (text: string) => send({ text, attachments: [], effort: "" }),
    describeContext,
    subscribe,
  };
}

export type Chat = ReturnType<typeof createChat>;
