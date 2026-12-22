import { createRequire } from "node:module";
import type { HostClient } from "@nox/core/hostClient";
import {
  query,
  type McpSdkServerConfigWithInstance,
  type SDKMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { AgentEvent } from "../types";
import type { AgentToolSpec } from "../types";
import type { CallTool } from "../types";
import { toolStep } from "../steps";
import {
  createAgentBridge,
  type AgentRuntime,
  createStepTracker,
  resumeSessionId,
  type AgentResult,
  type ParsedAgentRequest,
} from "../runner";
import {
  buildMcpServer,
  hostedMcpServerName,
  hostedMcpUrl,
  localMcpServerName,
} from "../mcpServer";
import { providerModelIds } from "../models";

const sessionPrefix = "claude:";
const claudeModels = providerModelIds("claude");

function canvasServer(call: CallTool, tools: readonly AgentToolSpec[]): McpSdkServerConfigWithInstance {
  return {
    type: "sdk",
    name: localMcpServerName,
    instance: buildMcpServer(call, tools),
  };
}

/**
 * The SDK finds its native `claude` binary with require.resolve, which in a
 * packaged app points inside app.asar. Electron can read from the archive but
 * can't spawn from it (spawn fails with ENOTDIR), so point at the copy that
 * electron-builder unpacks to app.asar.unpacked instead.
 */
function claudeExecutable(packaged: boolean): string | undefined {
  if (!packaged) return undefined;
  const suffix = process.platform === "win32" ? ".exe" : "";
  const candidates =
    process.platform === "linux"
      ? [`linux-${process.arch}`, `linux-${process.arch}-musl`]
      : [`${process.platform}-${process.arch}`];
  const require = createRequire(import.meta.url);
  for (const target of candidates) {
    try {
      const resolved = require.resolve(
        `@anthropic-ai/claude-agent-sdk-${target}/claude${suffix}`,
      );
      return resolved.replace(/app\.asar(?=[\\/])/, "app.asar.unpacked");
    } catch {}
  }
  return undefined;
}

/** "mcp__nox__read_note" → "read_note" */
function toolName(name: string) {
  return name.replace(/^mcp__[^_]+(?:_[^_]+)*?__/, "");
}

function userPrompt(
  text: string,
  files: { name: string; mediaType: string; data: string }[],
): string | AsyncIterable<SDKUserMessage> {
  if (!files.length) return text;
  const content = [
    ...files.map(({ name, mediaType, data }) =>
      mediaType === "application/pdf"
        ? {
            type: "document" as const,
            title: name,
            source: { type: "base64" as const, media_type: mediaType, data },
          }
        : {
            type: "image" as const,
            source: {
              type: "base64" as const,
              media_type: mediaType as "image/png",
              data,
            },
          },
    ),
    { type: "text" as const, text },
  ];
  return (async function* () {
    yield {
      type: "user",
      message: { role: "user", content },
      parent_tool_use_id: null,
      session_id: "",
    } as SDKUserMessage;
  })();
}

export async function runClaudeAssistant(
  client: HostClient | undefined,
  parsed: ParsedAgentRequest,
  signal: AbortSignal,
  runtime: AgentRuntime,
): Promise<AgentResult> {
  const model = z.enum(claudeModels).catch(claudeModels[0]).parse(parsed.model);
  const bridge = createAgentBridge(
    client,
    parsed.chatId,
    signal,
    runtime.replies,
    parsed.onEvent,
  );

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort);
  const timeout = setTimeout(abort, 300000);

  // Sessions saved before the Claude sidebar (no session prefix) start fresh.
  const resume = resumeSessionId(parsed, sessionPrefix);

  try {
    const run = query({
      prompt: userPrompt(parsed.promptText, parsed.binaryAttachments),
      options: {
        model,
        systemPrompt: parsed.instructions,
        cwd: runtime.cwd,
        pathToClaudeCodeExecutable: claudeExecutable(runtime.packaged),
        settingSources: [],
        tools: parsed.webSearch ? ["WebSearch", "WebFetch"] : [],
        mcpServers: parsed.oneShot
          ? {}
          : {
              [localMcpServerName]: canvasServer(bridge.call, parsed.tools),
              [hostedMcpServerName]: {
                type: "http",
                url: hostedMcpUrl,
              },
            },
        allowedTools: [
          ...(parsed.webSearch ? ["WebSearch", "WebFetch"] : []),
          ...(parsed.oneShot
            ? []
            : [
                ...parsed.tools.map(
                  ({ name }) => `mcp__${localMcpServerName}__${name}`,
                ),
                `mcp__${hostedMcpServerName}__read_me`,
                `mcp__${hostedMcpServerName}__export_to_excalidraw`,
              ]),
        ],
        persistSession: !parsed.oneShot,
        permissionMode: "dontAsk",
        thinking: { type: "adaptive", display: "summarized" },
        ...(parsed.reasoning && { effort: parsed.reasoning }),
        includePartialMessages: true,
        abortController: controller,
        resume,
        env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "nox/0.1.0" },
      },
    });

    const { steps, putStep } = createStepTracker(bridge);
    let liveText = "";
    let text = "";
    let sessionId: string | undefined;
    let usage: AgentEvent["usage"];

    for await (const message of run as AsyncIterable<SDKMessage>) {
      if ("session_id" in message && message.session_id)
        sessionId = message.session_id;
      // Ignore subagent traffic; the sidebar shows the main loop only.
      if (
        "parent_tool_use_id" in message &&
        message.parent_tool_use_id !== null
      )
        continue;

      if (message.type === "stream_event") {
        const event = message.event;
        if (event.type === "message_start") liveText = "";
        else if (
          event.type === "content_block_delta" &&
          event.delta.type === "text_delta"
        ) {
          liveText += event.delta.text;
          bridge.emit({ text: liveText });
        }
        continue;
      }

      if (message.type === "assistant") {
        for (const block of message.message.content) {
          if (block.type === "thinking" && block.thinking.trim())
            putStep({
              id: `${message.uuid}:${steps.size}`,
              kind: "reasoning",
              label: "Thinking",
              detail: block.thinking.trim(),
              status: "done",
            });
          else if (block.type === "tool_use") {
            const name = toolName(block.name);
            putStep({
              id: block.id,
              kind: "tool",
              ...toolStep(parsed.tools, name, block.input),
              status: "running",
            });
          }
        }
        continue;
      }

      if (message.type === "user") {
        const content = message.message.content;
        if (!Array.isArray(content)) continue;
        for (const block of content) {
          if (block.type !== "tool_result") continue;
          const step = steps.get(block.tool_use_id);
          if (!step) continue;
          const failed = block.is_error === true;
          const reason =
            failed && Array.isArray(block.content)
              ? block.content
                  .flatMap((part) => (part.type === "text" ? [part.text] : []))
                  .join(" ")
              : failed && typeof block.content === "string"
              ? block.content
              : undefined;
          putStep({
            ...step,
            status: failed ? "failed" : "done",
            detail: reason || step.detail,
          });
        }
        continue;
      }

      if (message.type === "result") {
        usage = {
          input: message.usage.input_tokens,
          output: message.usage.output_tokens,
        };
        bridge.emit({ usage });
        if (message.subtype !== "success")
          throw new Error(
            message.subtype === "error_max_turns"
              ? "Claude stopped after too many steps."
              : "Claude could not finish this request.",
          );
        if (message.is_error)
          throw new Error(message.result || "Claude failed.");
        text = message.result;
      }
    }

    if (signal.aborted) throw new Error("Request stopped.");
    if (!sessionId) throw new Error("Claude did not return a session ID.");
    return {
      text: text || liveText,
      threadId: sessionPrefix + sessionId,
      steps: [...steps.values()],
      usage,
    };
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
    bridge.cleanup("Claude turn ended.");
  }
}
