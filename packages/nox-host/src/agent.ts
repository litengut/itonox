import type { HostClient } from "@nox/core/hostClient";
import type { IndexEntry } from "@nox/agent/types";
import type { AgentRequest } from "@nox/ai/types";
import type { AgentResult, AgentRuntime } from "@nox/ai/runner";
import { createToolReplies, type ToolReplies } from "@nox/ai/replies";

export type AgentRunner = {
  run(
    client: HostClient,
    request: AgentRequest,
    signal: AbortSignal,
    runtime: AgentRuntime,
  ): Promise<AgentResult>;
  index(
    client: HostClient,
    notes: unknown,
    vocabulary: string[],
    model: string | undefined,
    signal: AbortSignal,
    runtime: AgentRuntime,
  ): Promise<IndexEntry[]>;
};

/** The real runner. Loaded on first use: it pulls in the provider SDKs. */
export const providerRunner: AgentRunner = {
  async run(client, request, signal, runtime) {
    const [{ runAssistant }, { agentInstructions }] = await Promise.all([
      import("@nox/ai/runner"),
      import("@nox/agent/tools"),
    ]);
    return runAssistant(client, request, agentInstructions, signal, runtime);
  },
  async index(client, notes, vocabulary, model, signal, runtime) {
    const { indexNotes } = await import("@nox/agent/indexing");
    return indexNotes(
      client,
      notes as Parameters<typeof indexNotes>[1],
      vocabulary,
      model,
      signal,
      runtime,
    );
  },
};

/**
 * Agent runs and background indexing of one host.
 *
 * - A client has at most one chat run at a time.
 * - A run, and an indexing job, stop when their client closes.
 * - A tool reply counts only from the client that started the run
 *   (`deliverReply` goes through `ToolReplies`, keyed by client id).
 */
export function createAgentRuns(options: {
  cwd: string;
  packaged: boolean;
  runner?: AgentRunner;
  replies?: ToolReplies;
}) {
  const runner = options.runner ?? providerRunner;
  const replies = options.replies ?? createToolReplies();
  const runtime: AgentRuntime = {
    cwd: options.cwd,
    packaged: options.packaged,
    replies,
  };
  const runs = new Map<string, AbortController>();

  return {
    async run(
      client: HostClient,
      request: AgentRequest,
    ): Promise<AgentResult | { stopped: true }> {
      if (runs.has(client.id))
        throw new Error("An agent already has a running request.");
      const controller = new AbortController();
      runs.set(client.id, controller);
      const unsubscribe = client.onClose(() => controller.abort());
      try {
        return await runner.run(client, request, controller.signal, runtime);
      } catch (error) {
        if (controller.signal.aborted) return { stopped: true };
        throw error;
      } finally {
        unsubscribe();
        runs.delete(client.id);
      }
    },
    stop(client: HostClient) {
      runs.get(client.id)?.abort();
    },
    /** A tool reply that `client` sent; ignored unless `client` has a run waiting on it. */
    deliverReply(client: HostClient, reply: unknown) {
      replies.deliver(client, reply);
    },
    async index(
      client: HostClient,
      notes: unknown,
      vocabulary: unknown,
      model: string | undefined,
    ) {
      const controller = new AbortController();
      const unsubscribe = client.onClose(() => controller.abort());
      try {
        return await runner.index(
          client,
          notes,
          Array.isArray(vocabulary) ? (vocabulary as string[]) : [],
          model,
          controller.signal,
          runtime,
        );
      } finally {
        unsubscribe();
      }
    },
  };
}

export type AgentRuns = ReturnType<typeof createAgentRuns>;
