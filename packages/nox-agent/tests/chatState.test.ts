import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({
  agent: vi.fn(),
  stopAgent: vi.fn(),
  onAgentEvent: vi.fn((_listener: (event: unknown) => void) => () => {}),
  onTool: vi.fn((_listener: (call: unknown) => void) => () => {}),
  reply: vi.fn(),
}));
const prefs = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@nox/core/bridge", () => ({ nox: bridge, hasBridge: () => true }));
vi.mock("@nox/core/preferences", async (original) => ({
  ...(await original<object>()),
  readPreference: (key: string) => prefs.get(key),
  writePreference: (key: string, value: unknown) => {
    if (value === undefined) prefs.delete(key);
    else prefs.set(key, value);
  },
}));

import { createRoot } from "solid-js";
import { libraryChatId, type Conversation } from "../src/chat";
import { createChat, type ChatHost } from "../src/chatState";
import type { IndexLogEntry, SavedChat } from "../src/ui/types";

// The tests run on Solid's server build, where signal writes apply but nothing
// reacts. The chat's plain mirrors and its preferences are what these check.

const submission = { text: "  hello  ", attachments: [], effort: "" as const };

function setup(overrides: Partial<ChatHost> = {}) {
  const logged: Omit<IndexLogEntry, "id">[] = [];
  const host: ChatHost = {
    latestNotes: () => [],
    activeNoteId: () => null,
    activeSpace: () => ({ id: "s", name: "Notes", tabs: [], pinned: [], active: null }) as never,
    active: () => null,
    settingsOpen: () => false,
    settingsSection: () => "general" as never,
    filter: () => "",
    flushCanvas: vi.fn(),
    open: vi.fn(),
    closeTab: vi.fn(),
    commands: () => ({ all: () => [], holds: () => true }) as never,
    turn: () => undefined,
    logIndex: (entry) => logged.push(entry),
    ...overrides,
  };
  const chat = createRoot(() => createChat(host));
  const conversation = () => prefs.get("claudeLibraryChat") as Conversation | undefined;
  const history = () => (prefs.get("claudeChatHistory") ?? []) as SavedChat[];
  return { chat, host, logged, conversation, history };
}

beforeEach(() => {
  prefs.clear();
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("send", () => {
  it("records the prompt and the reply, and runs the tasks queued for after the turn", async () => {
    const { chat, host, logged, conversation } = setup();
    const order: string[] = [];
    let release!: (value: unknown) => void;
    bridge.agent.mockReturnValue(new Promise((resolve) => (release = resolve)));

    const sending = chat.send(submission);
    expect(host.flushCanvas).toHaveBeenCalled();
    expect(chat.running()).toBe(libraryChatId);
    expect(chat.liveTurn()).toEqual({ chatId: libraryChatId, steps: [], text: "" });
    chat.afterTurn(() => order.push(`task, running: ${chat.running()}`));
    // One turn at a time.
    await chat.send(submission);
    expect(bridge.agent).toHaveBeenCalledTimes(1);

    release({
      text: "Hi!",
      threadId: "thread-1",
      steps: [{ id: "1", kind: "tool", label: "Tagged", status: "done" }],
      usage: { input: 2, output: 3 },
    });
    await sending;

    expect(bridge.agent.mock.calls[0]![0]).toMatchObject({
      prompt: "hello",
      chatId: libraryChatId,
      tools: [],
    });
    expect(conversation()?.threadId).toBe("thread-1");
    expect(conversation()?.messages.map(({ role, text }) => [role, text])).toEqual([
      ["You", "hello"],
      ["Codex", "Hi!"],
    ]);
    expect(conversation()?.messages[1]).toMatchObject({ tokens: 5 });
    expect(logged).toEqual([expect.objectContaining({ kind: "chat", prompt: "hello", tokens: 5, actions: 1 })]);
    expect(chat.running()).toBeNull();
    expect(chat.liveTurn()).toBeNull();
    expect(order).toEqual(["task, running: null"]);
    // The tasks ran once.
    await chat.send(submission);
    expect(order).toHaveLength(1);
  });

  it("keeps the partial reply when the turn is stopped", async () => {
    const { chat, logged, conversation } = setup();
    bridge.agent.mockImplementation(async () => {
      // A step the agent streamed before it was stopped.
      const listener = bridge.onAgentEvent.mock.calls[0]![0];
      listener({ chatId: libraryChatId, text: "Working on" });
      chat.stop();
      return { stopped: true };
    });
    chat.subscribe();

    await chat.send(submission);

    expect(bridge.stopAgent).toHaveBeenCalled();
    expect(conversation()?.messages.at(-1)).toMatchObject({
      role: "Status",
      text: "Working on\n\n_Stopped._",
    });
    expect(logged[0]).toMatchObject({ kind: "chat", stopped: true });
    expect(chat.stopping()).toBe(false);
    expect(chat.running()).toBeNull();
  });

  it("says so when nothing was streamed before the stop", async () => {
    const { chat, conversation } = setup();
    bridge.agent.mockResolvedValue({ stopped: true });
    await chat.send(submission);
    expect(conversation()?.messages.at(-1)).toMatchObject({ role: "Status", text: "Request stopped." });
  });

  it("shows an error as a status message, logs it, and still runs the queued tasks", async () => {
    const { chat, logged, conversation } = setup();
    const task = vi.fn();
    bridge.agent.mockImplementation(async () => {
      chat.afterTurn(task);
      throw new Error("offline");
    });

    await chat.send(submission);

    expect(conversation()?.messages.at(-1)).toMatchObject({ role: "Status", text: "offline" });
    expect(logged[0]).toMatchObject({ kind: "chat", error: "offline" });
    expect(task).toHaveBeenCalledOnce();
    expect(chat.running()).toBeNull();
    expect(chat.liveTurn()).toBeNull();
  });

  it("ignores an empty prompt", async () => {
    const { chat } = setup();
    await chat.send({ ...submission, text: "   " });
    expect(bridge.agent).not.toHaveBeenCalled();
    expect(chat.running()).toBeNull();
  });
});

describe("history", () => {
  const reply = (text: string) => bridge.agent.mockResolvedValueOnce({ text, steps: [], threadId: "t" });

  it("archives the chat on a new chat and brings an earlier one back", async () => {
    const { chat, conversation, history } = setup();
    reply("one");
    await chat.send({ ...submission, text: "first" });
    chat.newChat(libraryChatId);
    expect(conversation()).toBeUndefined();
    expect(history().map(({ title }) => title)).toEqual(["first"]);

    reply("two");
    await chat.send({ ...submission, text: "second" });
    const saved = history()[0]!;
    chat.openSavedChat(saved.id);

    // The current chat moved into the history, the saved one is open again.
    expect(conversation()?.messages[0]?.text).toBe("first");
    expect(history().map(({ title }) => title)).toEqual(["second"]);
    expect(chat.showClaude()).toBe(false); // server build: the memo does not react
    expect(chat.claudeDocked()).toBe(true);
  });

  it("archives nothing for a chat without a prompt, and deletes saved chats", async () => {
    const { chat, history } = setup();
    chat.newChat(libraryChatId);
    expect(history()).toEqual([]);
    reply("one");
    await chat.send({ ...submission, text: "first" });
    chat.newChat(libraryChatId);
    chat.deleteSavedChat(history()[0]!.id);
    expect(history()).toEqual([]);
    expect(prefs.has("claudeChatHistory")).toBe(false);
  });

  it("leaves the chat alone while a turn is running", async () => {
    const { chat, conversation } = setup();
    let release!: (value: unknown) => void;
    bridge.agent.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const sending = chat.send(submission);
    chat.newChat(libraryChatId);
    expect(conversation()?.messages).toHaveLength(1);
    release({ text: "ok", steps: [] });
    await sending;
  });

  it("restores the saved chat and history from the preferences", () => {
    prefs.set("claudeLibraryChat", { threadId: "t", messages: [{ role: "You", text: "earlier" }] });
    prefs.set("claudeChatHistory", [
      { id: "a", title: "old", updated: 1, conversation: { messages: [{ role: "You", text: "old" }] } },
    ]);
    const { chat } = setup();
    expect(chat.chatConversation()?.threadId).toBe("t");
    expect(chat.claudeTabTitle()).toBe("earlier");
    expect(chat.chatHistory().map(({ id }) => id)).toEqual(["a"]);
  });

  it("starts empty when the saved preferences are malformed", () => {
    prefs.set("claudeLibraryChat", { messages: "nope" });
    prefs.set("claudeChatHistory", [{ id: "bad", title: 5 }]);
    const { chat } = setup();
    expect(chat.chatConversation()).toBeUndefined();
    expect(chat.chatHistory()).toEqual([]);
  });
});

describe("subscriptions", () => {
  it("answers a tool call with an error while the agent extension is off", async () => {
    const { chat } = setup();
    const unsubscribe = chat.subscribe();
    bridge.onTool.mock.calls[0]![0]({ id: "call-1", chatId: libraryChatId, name: "x", args: {} });
    await vi.waitFor(() => expect(bridge.reply).toHaveBeenCalled());
    expect(bridge.reply).toHaveBeenCalledWith({ id: "call-1", error: "The assistant is not available." });
    unsubscribe();
  });
});
