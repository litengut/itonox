import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { app, type WebContents } from "electron";
import { z } from "zod";
import type { AgentEvent } from "./bridge";
import type { AgentStep } from "./src/notes";
import { agentInstructions, toolDefinitions, toolDetail, toolLabels } from "./agent";
import {
  augmentedEnv,
  createAgentBridge,
  resolveBinary,
  type AgentResult,
  type ParsedAgentRequest,
} from "./agentRunner";
import {
  hostedMcpServerName,
  hostedMcpUrl,
  localMcpServerName,
  startItonoxMcpServer,
} from "./mcpServer";

const antigravityModels = [
  "gemini-4-neon",
  "gemini-4-carbon",
  "gemini-4-hydrogen",
] as const;
const sessionPrefix = "antigravity:";

type JsonRpcMessage = {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
};

type AcpConfigOption = {
  id: string;
  currentValue?: string;
  options?: { value: string; name?: string }[];
};

type AcpSessionResponse = {
  sessionId: string;
  configOptions?: AcpConfigOption[];
};

type AcpPromptResponse = {
  stopReason?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
};

function isInternalMcpSchemaRead(name: string, args: Record<string, unknown>) {
  if (name !== "read_file") return false;
  const target = typeof args.Path === "string" ? args.Path : "";
  return (
    target.includes(`/mcp/${localMcpServerName}/`) ||
    target.includes(`/mcp/${hostedMcpServerName}/`)
  );
}

function mapToolUpdate(
  update: Record<string, unknown>,
): { id: string; step: AgentStep } | null {
  const id = typeof update.toolCallId === "string" ? update.toolCallId : "";
  if (!id) return null;

  const rawName = typeof update.name === "string" ? update.name : "";
  const rawArgs =
    update.args && typeof update.args === "object"
      ? (update.args as Record<string, unknown>)
      : update.rawInput && typeof update.rawInput === "object"
        ? (update.rawInput as Record<string, unknown>)
        : {};

  if (isInternalMcpSchemaRead(rawName, rawArgs)) return null;

  const rawStatus = typeof update.status === "string" ? update.status : "";
  const status: AgentStep["status"] =
    rawStatus === "failed"
      ? "failed"
      : rawStatus === "completed"
        ? "done"
        : "running";

  if (rawName === "call_mcp_tool") {
    const tool =
      typeof rawArgs.ToolName === "string" ? rawArgs.ToolName : rawName;
    const toolArgs =
      rawArgs.Arguments && typeof rawArgs.Arguments === "object"
        ? rawArgs.Arguments
        : undefined;
    const errorDetail =
      status === "failed" && typeof update.rawOutput === "string"
        ? update.rawOutput.slice(0, 200)
        : undefined;
    return {
      id,
      step: {
        id,
        kind: "tool",
        label: toolLabels[tool] ?? tool.replace(/_/g, " "),
        detail: errorDetail || toolDetail(tool, toolArgs),
        status,
      },
    };
  }

  const kind: AgentStep["kind"] =
    update.kind === "execute" ? "command" : "tool";
  const title =
    typeof update.title === "string" && update.title.trim()
      ? update.title.trim()
      : rawName.replace(/_/g, " ") || "Tool";

  return {
    id,
    step: {
      id,
      kind,
      label: title,
      status,
    },
  };
}

function pickThoughtLevel(
  requested: string | undefined,
  configOptions: AcpConfigOption[] | undefined,
): string | undefined {
  if (!requested) return undefined;
  const option = configOptions?.find((item) => item.id === "thought_level");
  const allowed = option?.options?.map((o) => o.value);
  if (!allowed?.length) {
    return requested === "max" ? "xhigh" : requested;
  }
  if (allowed.includes(requested)) return requested;
  if (requested === "max" && allowed.includes("xhigh")) return "xhigh";
  if ((requested === "max" || requested === "xhigh") && allowed.includes("high"))
    return "high";
  return allowed[allowed.length - 1];
}

export async function runAntigravityAssistant(
  sender: WebContents,
  parsed: ParsedAgentRequest,
  signal: AbortSignal,
): Promise<AgentResult> {
  const model = z
    .enum(antigravityModels)
    .catch(antigravityModels[0])
    .parse(parsed.model);
  const bridge = createAgentBridge(sender, parsed.chatId, signal);
  const mcpServer = await startItonoxMcpServer(bridge.call);

  const agyBin = resolveBinary("agy");
  let child: ChildProcessWithoutNullStreams | null = null;
  let rl: ReturnType<typeof createInterface> | null = null;
  let activeSessionId: string | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const stderrChunks: string[] = [];

  const pendingRpc = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let nextRpcId = 1;

  const sendJson = (payload: Record<string, unknown>) => {
    if (!child || child.killed || !child.stdin.writable) return;
    child.stdin.write(JSON.stringify(payload) + "\n");
  };

  const rpc = <T = unknown>(
    method: string,
    params: Record<string, unknown>,
  ): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      if (!child || child.killed || !child.stdin.writable) {
        reject(new Error("Antigravity process is not running."));
        return;
      }
      const id = nextRpcId++;
      pendingRpc.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      sendJson({ jsonrpc: "2.0", id, method, params });
    });

  const abort = () => {
    if (activeSessionId) {
      sendJson({
        jsonrpc: "2.0",
        method: "session/cancel",
        params: { sessionId: activeSessionId },
      });
    }
    if (child && !child.killed) {
      child.kill("SIGTERM");
    }
  };
  signal.addEventListener("abort", abort);
  timeout = setTimeout(() => {
    timedOut = true;
    abort();
  }, 300000);

  try {
    child = spawn(agyBin, ["acp", "--stdio", "--sandbox"], {
      cwd: app.getPath("userData"),
      env: augmentedEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.on("error", () => {});

    const spawnError = new Promise<never>((_, reject) => {
      child!.once("error", (err) => {
        const code = (err as NodeJS.ErrnoException).code;
        reject(
          new Error(
            code === "ENOENT"
              ? "Antigravity CLI (agy) was not found. Install it and ensure `agy` is on your PATH."
              : `Failed to start Antigravity: ${err.message}`,
          ),
        );
      });
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderrChunks.push(text);
      if (stderrChunks.length > 20) stderrChunks.shift();
    });

    child.once("exit", (code, sig) => {
      const reason = signal.aborted
        ? "Request stopped."
        : timedOut
          ? "Antigravity timed out after 5 minutes."
          : `Antigravity exited unexpectedly (${sig ?? code ?? "unknown"}). ${stderrChunks.join("").trim()}`.trim();
      for (const { reject } of pendingRpc.values()) {
        reject(new Error(reason));
      }
      pendingRpc.clear();
    });

    const steps = new Map<string, AgentStep>();
    const putStep = (step: AgentStep) => {
      steps.set(step.id, step);
      bridge.emit({ step });
    };

    let liveText = "";
    let thoughtText = "";
    let thoughtIndex = 0;
    let currentConfigOptions: AcpConfigOption[] | undefined;

    rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      let msg: JsonRpcMessage;
      try {
        msg = JSON.parse(line) as JsonRpcMessage;
      } catch {
        return;
      }

      if (msg.id !== undefined && typeof msg.id === "number" && pendingRpc.has(msg.id)) {
        const entry = pendingRpc.get(msg.id)!;
        pendingRpc.delete(msg.id);
        if (msg.error) {
          entry.reject(
            new Error(msg.error.message || "Antigravity request failed."),
          );
        } else {
          entry.resolve(msg.result);
        }
        return;
      }

      // Only auto-approve Itonox/hosted MCP tool calls and their schema reads;
      // deny shell execution and arbitrary filesystem writes.
      if (msg.id !== undefined && msg.method === "session/request_permission") {
        const toolCall = (msg.params?.toolCall ?? {}) as Record<string, unknown>;
        const rawName = typeof toolCall.name === "string" ? toolCall.name : "";
        const rawTitle = typeof toolCall.title === "string" ? toolCall.title : "";
        const rawKind = typeof toolCall.kind === "string" ? toolCall.kind : "";
        const rawArgs =
          toolCall.rawInput && typeof toolCall.rawInput === "object"
            ? (toolCall.rawInput as Record<string, unknown>)
            : toolCall.args && typeof toolCall.args === "object"
              ? (toolCall.args as Record<string, unknown>)
              : {};
        const serverName =
          typeof rawArgs.ServerName === "string"
            ? rawArgs.ServerName
            : typeof rawArgs.serverName === "string"
              ? rawArgs.serverName
              : "";
        const isAllowedServer =
          serverName === localMcpServerName ||
          serverName === hostedMcpServerName;
        const isMcpSchemaPath =
          typeof rawArgs.Path === "string" &&
          (rawArgs.Path.includes(`/mcp/${localMcpServerName}/`) ||
            rawArgs.Path.includes(`/mcp/${hostedMcpServerName}/`));
        const isItonoxToolName =
          rawName in toolDefinitions ||
          rawTitle in toolDefinitions ||
          rawTitle.startsWith(`${localMcpServerName}:`) ||
          rawTitle.startsWith(`${hostedMcpServerName}:`);
        const isSafeMcp =
          rawKind !== "execute" &&
          rawKind !== "edit" &&
          rawKind !== "delete" &&
          (rawName === "call_mcp_tool" ||
            isAllowedServer ||
            isMcpSchemaPath ||
            isItonoxToolName);
        const options = Array.isArray(msg.params?.options)
          ? (msg.params.options as { optionId?: string; kind?: string }[])
          : [];
        const allow = isSafeMcp
          ? (options.find(
              (o) => o.kind === "allow_once" || o.kind === "allow_always",
            ) ?? options[0])
          : undefined;
        const rejectOption = !isSafeMcp
          ? options.find((o) => o.kind === "reject_once" || o.kind === "reject_always")
          : undefined;
        sendJson({
          jsonrpc: "2.0",
          id: msg.id,
          result: allow?.optionId
            ? { outcome: { outcome: "selected", optionId: allow.optionId } }
            : rejectOption?.optionId
              ? { outcome: { outcome: "selected", optionId: rejectOption.optionId } }
              : { outcome: { outcome: "cancelled" } },
        });
        return;
      }

      if (msg.method !== "session/update") return;
      const update = msg.params?.update as Record<string, unknown> | undefined;
      if (!update) return;
      const kind = update.sessionUpdate;

      if (kind === "config_option_update" && Array.isArray(update.configOptions)) {
        currentConfigOptions = update.configOptions as AcpConfigOption[];
        return;
      }

      if (kind === "agent_message_chunk") {
        const content = update.content as { type?: string; text?: string } | undefined;
        if (content?.type === "text" && typeof content.text === "string") {
          if (thoughtText.trim()) {
            putStep({
              id: `thought:${thoughtIndex}`,
              kind: "reasoning",
              label: "Thinking",
              detail: thoughtText.trim(),
              status: "done",
            });
            thoughtText = "";
            thoughtIndex++;
          }
          liveText += content.text;
          bridge.emit({ text: liveText });
        }
        return;
      }

      if (kind === "agent_thought_chunk") {
        const content = update.content as { type?: string; text?: string } | undefined;
        if (content?.type === "text" && typeof content.text === "string") {
          thoughtText += content.text;
          if (thoughtText.trim()) {
            putStep({
              id: `thought:${thoughtIndex}`,
              kind: "reasoning",
              label: "Thinking",
              detail: thoughtText.trim(),
              status: "running",
            });
          }
        }
        return;
      }

      if (kind === "tool_call" || kind === "tool_call_update") {
        if (thoughtText.trim()) {
          putStep({
            id: `thought:${thoughtIndex}`,
            kind: "reasoning",
            label: "Thinking",
            detail: thoughtText.trim(),
            status: "done",
          });
          thoughtText = "";
          thoughtIndex++;
        }
        const mapped = mapToolUpdate(update);
        if (mapped) putStep(mapped.step);
        return;
      }

      if (kind === "plan" && Array.isArray(update.entries)) {
        const items = (
          update.entries as { content?: string; status?: string }[]
        )
          .filter((e) => typeof e.content === "string")
          .map((e) => ({
            text: e.content!,
            completed: e.status === "completed",
          }));
        if (items.length) {
          putStep({
            id: "plan",
            kind: "plan",
            label: "Plan",
            status: items.every((i) => i.completed) ? "done" : "running",
            items,
          });
        }
      }
    });

    await Promise.race([
      rpc("initialize", {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: "itonox", version: "0.1.0" },
      }),
      spawnError,
    ]);

    const mcpServers = [
      { type: "http", name: localMcpServerName, url: mcpServer.url, headers: [] },
      { type: "http", name: hostedMcpServerName, url: hostedMcpUrl, headers: [] },
    ];
    const cwd = app.getPath("userData");
    const resumeId = parsed.threadId?.startsWith(sessionPrefix)
      ? parsed.threadId.slice(sessionPrefix.length)
      : undefined;

    let session: AcpSessionResponse | undefined;
    if (resumeId) {
      try {
        const loaded = (await rpc<Partial<AcpSessionResponse>>("session/load", {
          sessionId: resumeId,
          cwd,
          mcpServers,
        })) ?? {};
        session = {
          sessionId: loaded.sessionId || resumeId,
          configOptions: loaded.configOptions,
        };
      } catch {
        // Fall back to a fresh session if the previous one is no longer loadable.
      }
    }

    if (!session) {
      session = await rpc<AcpSessionResponse>("session/new", {
        cwd,
        mcpServers,
        _meta: {
          antigravity: {
            systemPrompt: { append: agentInstructions },
          },
        },
      });
    }

    activeSessionId = session.sessionId;
    currentConfigOptions = session.configOptions ?? currentConfigOptions;

    try {
      const updated = await rpc<{ configOptions?: AcpConfigOption[] }>(
        "session/set_config_option",
        {
          sessionId: activeSessionId,
          configId: "model",
          value: model,
        },
      );
      if (updated?.configOptions) currentConfigOptions = updated.configOptions;
    } catch {
      // Ignore if model is already active or unavailable.
    }

    const level = pickThoughtLevel(parsed.reasoning, currentConfigOptions);
    if (level) {
      try {
        await rpc("session/set_config_option", {
          sessionId: activeSessionId,
          configId: "thought_level",
          value: level,
        });
      } catch {
        // Ignore unsupported thought levels for a model.
      }
    }

    const promptBlocks: Record<string, unknown>[] = [];
    const skippedPdfs: string[] = [];
    for (const file of parsed.binaryAttachments) {
      if (file.mediaType === "application/pdf") {
        skippedPdfs.push(file.name);
        continue;
      }
      promptBlocks.push({
        type: "image",
        mimeType: file.mediaType,
        data: file.data,
      });
    }
    const promptText = skippedPdfs.length
      ? `${parsed.promptText}\n\nNote: PDF attachments (${skippedPdfs.join(", ")}) could not be sent to Antigravity. Let the user know if you need their contents.`
      : parsed.promptText;
    promptBlocks.push({ type: "text", text: promptText });

    const response = await rpc<AcpPromptResponse>("session/prompt", {
      sessionId: activeSessionId,
      prompt: promptBlocks,
    });

    if (thoughtText.trim()) {
      putStep({
        id: `thought:${thoughtIndex}`,
        kind: "reasoning",
        label: "Thinking",
        detail: thoughtText.trim(),
        status: "done",
      });
      thoughtText = "";
    }

    let usage: AgentEvent["usage"];
    if (response?.usage) {
      const input = response.usage.inputTokens ?? 0;
      const output = response.usage.outputTokens ?? 0;
      if (input || output) {
        usage = { input, output };
        bridge.emit({ usage });
      }
    }

    if (signal.aborted) throw new Error("Request stopped.");
    if (timedOut) throw new Error("Antigravity timed out after 5 minutes.");
    if (!activeSessionId)
      throw new Error("Antigravity did not return a session ID.");

    return {
      text: liveText,
      threadId: sessionPrefix + activeSessionId,
      steps: [...steps.values()],
      usage,
    };
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
    rl?.close();
    if (child && !child.killed) {
      child.kill("SIGTERM");
    }
    await mcpServer.close();
    bridge.cleanup("Antigravity turn ended.");
  }
}
