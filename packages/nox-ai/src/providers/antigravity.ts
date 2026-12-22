import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import type { HostClient } from "@nox/core/hostClient";
import { z } from "zod";
import { isRecord } from "@nox/core/guards";
import type { AgentEvent } from "../types";
import type { AgentStep } from "../types";
import type { AgentToolSpec } from "../types";
import { toolStep } from "../steps";
import {
  augmentedEnv,
  createAgentBridge,
  type AgentRuntime,
  createStepTracker,
  resumeSessionId,
  resolveBinary,
  type AgentResult,
  type ParsedAgentRequest,
} from "../runner";
import {
  hostedMcpServerName,
  hostedMcpUrl,
  localMcpServerName,
  startNoxMcpServer,
} from "../mcpServer";
import { providerModelIds } from "../models";

const antigravityModels = providerModelIds("antigravity");
const sessionPrefix = "antigravity:";

const jsonRpcMessageSchema = z.object({
  jsonrpc: z.string().optional(),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  result: z.unknown().optional(),
  error: z
    .object({ code: z.number().optional(), message: z.string().optional(), data: z.unknown().optional() })
    .optional(),
});
type JsonRpcMessage = z.infer<typeof jsonRpcMessageSchema>;

type PermissionOption = { optionId?: string; kind?: string };

/** The options of a permission request, keeping only well-formed entries. */
function permissionOptions(value: unknown): PermissionOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PermissionOption[] =>
    isRecord(item)
      ? [
          {
            ...(typeof item.optionId === "string" && { optionId: item.optionId }),
            ...(typeof item.kind === "string" && { kind: item.kind }),
          },
        ]
      : [],
  );
}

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

const hostedAllowedTools = new Set(["read_me", "export_to_excalidraw"]);
const webSearchToolNames = new Set([
  "search_web",
  "web_search",
  "read_url_content",
  "fetch_url",
  "web_fetch",
]);

function isAllowedMcpServer(name: string) {
  return name === localMcpServerName || name === hostedMcpServerName;
}

function isSafeSessionId(sessionId: string | undefined): sessionId is string {
  return (
    typeof sessionId === "string" &&
    sessionId.length > 0 &&
    !sessionId.includes("/") &&
    !sessionId.includes("\\") &&
    !sessionId.includes("..")
  );
}

function isAllowedAntigravityReadPath(target: string, sessionId?: string) {
  if (!target || target.includes("..")) return false;
  const normalized = target.replace(/\\/g, "/");
  if (
    normalized.includes(`/mcp/${localMcpServerName}/`) ||
    normalized.includes(`/mcp/${hostedMcpServerName}/`)
  ) {
    return true;
  }
  if (
    isSafeSessionId(sessionId) &&
    normalized.includes(`/brain/${sessionId}/.system_generated/`)
  ) {
    return true;
  }
  return false;
}

function extractTargetPaths(
  record: Record<string, unknown>,
  rawArgs: Record<string, unknown>,
): string[] {
  const argPath =
    typeof rawArgs.Path === "string"
      ? rawArgs.Path
      : typeof rawArgs.path === "string"
        ? rawArgs.path
        : typeof rawArgs.AbsolutePath === "string"
          ? rawArgs.AbsolutePath
          : "";
  if (argPath) return [argPath];

  if (Array.isArray(record.locations)) {
    const paths = record.locations.flatMap((loc) =>
      isRecord(loc) && typeof loc.path === "string" && loc.path.trim()
        ? [loc.path.trim()]
        : [],
    );
    if (paths.length) return paths;
  }
  return [];
}

export function antigravitySystemPrompt(
  basePrompt: string,
  options: { hasMcp: boolean; webSearch?: boolean },
): string {
  const lines = [
    "Environment constraints",
    "- Shell and terminal commands (run_command) and local file writes (write_file, edit_file) are disabled and will be rejected. Never run shell commands, Python, or terminal scripts.",
  ];
  if (options.hasMcp) {
    lines.push(
      `- Use only the ${localMcpServerName} and ${hostedMcpServerName} MCP tools (via call_mcp_tool)${options.webSearch ? " and web search tools" : ""} to inspect and edit Nox.`,
      "- To read an MCP tool's JSON schema file or a saved tool output file, always use read_file — never run_command.",
    );
  } else if (options.webSearch) {
    lines.push("- Use only web search tools when external lookup is needed.");
  }
  return `${basePrompt}\n\n${lines.join("\n")}`;
}

function matchesAllowedToolLabel(
  label: string,
  allowedToolNames: ReadonlySet<string>,
) {
  const trimmed = label.trim();
  if (!trimmed) return false;
  if (allowedToolNames.has(trimmed)) return true;

  for (const server of [localMcpServerName, hostedMcpServerName]) {
    for (const prefix of [
      `${server}:`,
      `${server}/`,
      `${server} / `,
      `${server}__`,
      `mcp__${server}__`,
      `mcp_${server}_`,
    ]) {
      if (trimmed.startsWith(prefix)) {
        const rest = trimmed.slice(prefix.length).trim();
        if (!rest || allowedToolNames.has(rest)) return true;
      }
    }
  }

  const structured =
    /^(?:(?:call|run|use)\s+)?(?:mcp(?:\s+tool)?\s+)?(?:([a-z0-9_-]+)(?::|\/|\s*\/\s*|__))?([a-z0-9_-]+)(?:\s*\(([a-z0-9_-]+)\))?$/i.exec(
      trimmed,
    );
  if (!structured) return false;
  const [, prefixServer, toolName, parenServer] = structured;
  const server = prefixServer || parenServer || "";
  if (server && !isAllowedMcpServer(server)) return false;
  return !!toolName && allowedToolNames.has(toolName);
}

/**
 * Decides whether to auto-approve an Antigravity ACP `session/request_permission`
 * request. Allows Nox/hosted Excalidraw MCP tool calls (even when ACP tags
 * them as `kind: "execute"`) and reads of their generated MCP schema files,
 * while denying shell execution and arbitrary filesystem access.
 */
export function shouldAllowAntigravityPermission(
  toolCall: Record<string, unknown>,
  tools: readonly AgentToolSpec[],
  options: { webSearch?: boolean; sessionId?: string } = {},
): boolean {
  const rawName = typeof toolCall.name === "string" ? toolCall.name.trim() : "";
  const rawTitle = typeof toolCall.title === "string" ? toolCall.title.trim() : "";
  const rawKind = typeof toolCall.kind === "string" ? toolCall.kind.trim() : "";
  const rawArgs =
    (isRecord(toolCall.rawInput) ? toolCall.rawInput : undefined) ??
    (isRecord(toolCall.args) ? toolCall.args : undefined) ??
    {};
  const meta = isRecord(toolCall._meta) ? toolCall._meta : {};

  // Never auto-approve shell commands.
  if (
    rawName === "run_command" ||
    rawName === "bash" ||
    typeof rawArgs.CommandLine === "string" ||
    typeof rawArgs.command === "string"
  ) {
    return false;
  }

  // Allow reading generated MCP tool schemas and this session's saved tool outputs.
  const targetPaths = extractTargetPaths(toolCall, rawArgs);
  if (
    rawKind !== "edit" &&
    rawKind !== "delete" &&
    targetPaths.length > 0 &&
    targetPaths.every((p) => isAllowedAntigravityReadPath(p, options.sessionId))
  ) {
    return true;
  }

  const serverName =
    typeof rawArgs.ServerName === "string"
      ? rawArgs.ServerName
      : typeof rawArgs.serverName === "string"
        ? rawArgs.serverName
        : typeof meta.serverName === "string"
          ? meta.serverName
          : typeof meta.mcpServer === "string"
            ? meta.mcpServer
            : "";

  if (serverName) return isAllowedMcpServer(serverName);

  const allowedToolNames = new Set([
    ...tools.map((tool) => tool.name),
    ...hostedAllowedTools,
    ...(options.webSearch ? webSearchToolNames : []),
  ]);
  const argToolName =
    typeof rawArgs.ToolName === "string"
      ? rawArgs.ToolName
      : typeof rawArgs.toolName === "string"
        ? rawArgs.toolName
        : typeof meta.toolName === "string"
          ? meta.toolName
          : "";

  if (argToolName && allowedToolNames.has(argToolName)) return true;
  if (rawName === "call_mcp_tool") {
    return !rawTitle || matchesAllowedToolLabel(rawTitle, allowedToolNames);
  }
  if (matchesAllowedToolLabel(rawName, allowedToolNames)) return true;
  if (matchesAllowedToolLabel(rawTitle, allowedToolNames)) return true;

  return false;
}

function isInternalAntigravityRead(
  update: Record<string, unknown>,
  name: string,
  args: Record<string, unknown>,
  sessionId?: string,
) {
  if (name !== "read_file" && !(name === "" && update.kind === "read")) {
    return false;
  }
  const targetPaths = extractTargetPaths(update, args);
  return (
    targetPaths.length > 0 &&
    targetPaths.every((p) => isAllowedAntigravityReadPath(p, sessionId))
  );
}

export function mapToolUpdate(
  update: Record<string, unknown>,
  tools: readonly AgentToolSpec[],
  sessionId?: string,
): { id: string; step: AgentStep } | null {
  const id = typeof update.toolCallId === "string" ? update.toolCallId : "";
  if (!id) return null;

  const rawName = typeof update.name === "string" ? update.name : "";
  const rawArgs =
    (isRecord(update.args) ? update.args : undefined) ??
    (isRecord(update.rawInput) ? update.rawInput : undefined) ??
    {};

  if (isInternalAntigravityRead(update, rawName, rawArgs, sessionId)) return null;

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
        ...toolStep(tools, tool, toolArgs),
        ...(errorDetail && { detail: errorDetail }),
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
  client: HostClient | undefined,
  parsed: ParsedAgentRequest,
  signal: AbortSignal,
  runtime: AgentRuntime,
): Promise<AgentResult> {
  const model = z
    .enum(antigravityModels)
    .catch(antigravityModels[0])
    .parse(parsed.model);
  const bridge = createAgentBridge(
    client,
    parsed.chatId,
    signal,
    runtime.replies,
    parsed.onEvent,
  );
  const mcpServer = parsed.oneShot
    ? undefined
    : await startNoxMcpServer(bridge.call, parsed.tools);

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
      cwd: runtime.cwd,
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

    const { steps, putStep } = createStepTracker(bridge);

    let liveText = "";
    let thoughtText = "";
    let thoughtIndex = 0;
    let currentConfigOptions: AcpConfigOption[] | undefined;

    rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      let msg: JsonRpcMessage;
      try {
        const parsed = jsonRpcMessageSchema.safeParse(JSON.parse(line));
        if (!parsed.success) return;
        msg = parsed.data;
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

      // Only auto-approve Nox/hosted MCP tool calls and their schema reads;
      // deny shell execution and arbitrary filesystem writes.
      if (msg.id !== undefined && msg.method === "session/request_permission") {
        const toolCallValue = msg.params?.toolCall;
        const toolCall = isRecord(toolCallValue) ? toolCallValue : {};
        const isSafeMcp = shouldAllowAntigravityPermission(toolCall, parsed.tools, {
          webSearch: parsed.webSearch,
          sessionId: activeSessionId,
        });
        if (!isSafeMcp) {
          const rawArgs =
            (isRecord(toolCall.rawInput) ? toolCall.rawInput : undefined) ??
            (isRecord(toolCall.args) ? toolCall.args : undefined) ??
            {};
          console.warn("[antigravity] denied permission request", {
            name: typeof toolCall.name === "string" ? toolCall.name : "",
            title: typeof toolCall.title === "string" ? toolCall.title : "",
            kind: typeof toolCall.kind === "string" ? toolCall.kind : "",
            argKeys: Object.keys(rawArgs),
          });
        }
        const options = permissionOptions(msg.params?.options);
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
      const update = isRecord(msg.params?.update) ? msg.params.update : undefined;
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
        const mapped = mapToolUpdate(update, parsed.tools, activeSessionId);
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
        clientInfo: { name: "nox", version: "0.1.0" },
      }),
      spawnError,
    ]);

    const mcpServers = mcpServer
      ? [
          { type: "http", name: localMcpServerName, url: mcpServer.url, headers: [] },
          { type: "http", name: hostedMcpServerName, url: hostedMcpUrl, headers: [] },
        ]
      : [];
    const cwd = runtime.cwd;
    const resumeId = resumeSessionId(parsed, sessionPrefix);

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
            systemPrompt: {
              append: antigravitySystemPrompt(
                parsed.instructions,
                { hasMcp: Boolean(mcpServer), webSearch: parsed.webSearch },
              ),
            },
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
    for (const file of parsed.binaryAttachments) {
      promptBlocks.push({
        type: "image",
        mimeType: file.mediaType,
        data: file.data,
      });
    }
    promptBlocks.push({ type: "text", text: parsed.promptText });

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
    await mcpServer?.close();
    bridge.cleanup("Antigravity turn ended.");
  }
}
