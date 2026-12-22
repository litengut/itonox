import { describe, expect, it } from "vitest";
import type { AgentRequest } from "@nox/ai/types";
import { createAgentBridge } from "@nox/ai/runner";
import { createAgentRuns, type AgentRunner } from "../src/agent";
import { fakeClient } from "./fakeClient";

const request = {} as AgentRequest;
const text = (value: unknown) => ({ text: String(value), threadId: "t", steps: [] });
const toolCalls = (client: ReturnType<typeof fakeClient>) =>
  client.sent.filter((message) => message.channel === "agent:tool");

/** A runner that asks the client to run one tool, through the real agent bridge. */
const toolRunner: AgentRunner = {
  async run(client, _request, signal, runtime) {
    const bridge = createAgentBridge(client, "chat", signal, runtime.replies);
    try {
      return text(await bridge.call("read_note", { id: "a" }));
    } finally {
      bridge.cleanup("done");
    }
  },
  index: async () => [],
};
/** A runner that never finishes on its own. */
const hangingRunner: AgentRunner = {
  run: (_client, _request, signal) =>
    new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(new Error("aborted"))),
    ),
  index: (_client, _notes, _vocabulary, _model, signal) =>
    new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(new Error("aborted"))),
    ),
};

describe("agent runs", () => {
  it("accepts a tool reply only from the client that started the run", async () => {
    const runs = createAgentRuns({ cwd: "/tmp", packaged: false, runner: toolRunner });
    const owner = fakeClient("1");
    const other = fakeClient("2");
    const run = runs.run(owner, request);
    await Promise.resolve();
    const [{ payload }] = toolCalls(owner);
    const { id } = payload as { id: string };

    // Another client, even knowing the call id, cannot answer it.
    runs.deliverReply(other, { id, result: "from another window" });
    let settled = false;
    void run.then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(settled).toBe(false);

    runs.deliverReply(owner, { id, result: "from the owner" });
    expect(await run).toMatchObject({ text: "from the owner" });
    expect(toolCalls(other)).toEqual([]);
  });

  it("turns a tool error reply into a failed call", async () => {
    const runs = createAgentRuns({ cwd: "/tmp", packaged: false, runner: toolRunner });
    const owner = fakeClient("1");
    const run = runs.run(owner, request);
    await Promise.resolve();
    const { id } = toolCalls(owner)[0]!.payload as { id: string };
    runs.deliverReply(owner, { id, error: "no such note" });
    await expect(run).rejects.toThrow("no such note");
  });

  it("allows one run per client, and a new one after it ends", async () => {
    const runs = createAgentRuns({ cwd: "/tmp", packaged: false, runner: hangingRunner });
    const a = fakeClient("1");
    const b = fakeClient("2");
    const first = runs.run(a, request);
    await expect(runs.run(a, request)).rejects.toThrow("already has a running request");
    const second = runs.run(b, request); // another client is not blocked
    runs.stop(a);
    expect(await first).toEqual({ stopped: true });
    const again = runs.run(a, request);
    runs.stop(a);
    expect(await again).toEqual({ stopped: true });
    runs.stop(b);
    expect(await second).toEqual({ stopped: true });
  });

  it("stops a run when its client closes, and leaves other clients' runs alone", async () => {
    const runs = createAgentRuns({ cwd: "/tmp", packaged: false, runner: hangingRunner });
    const closing = fakeClient("1");
    const staying = fakeClient("2");
    const closed = runs.run(closing, request);
    const kept = runs.run(staying, request);
    closing.close();
    expect(await closed).toEqual({ stopped: true });
    let settled = false;
    void kept.then(() => (settled = true), () => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(settled).toBe(false);
    runs.stop(staying);
    await kept;
  });

  it("stops indexing when its client closes", async () => {
    const runs = createAgentRuns({ cwd: "/tmp", packaged: false, runner: hangingRunner });
    const client = fakeClient("1");
    const indexing = runs.index(client, [], [], undefined);
    client.close();
    await expect(indexing).rejects.toThrow("aborted");
  });

  it("rejects a tool call on a client that has already closed", async () => {
    const runs = createAgentRuns({ cwd: "/tmp", packaged: false, runner: toolRunner });
    const owner = fakeClient("1");
    owner.close();
    await expect(runs.run(owner, request)).rejects.toThrow("Nox window closed.");
    expect(toolCalls(owner)).toEqual([]);
  });
});
