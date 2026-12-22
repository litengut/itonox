import { randomUUID } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import type { HostClient } from "@nox/core/hostClient";
import { z } from "zod";
import type { AgentEvent } from "../types";
import type { AgentStep } from "../types";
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

const codexModels = providerModelIds("codex");
const sessionPrefix = "codex:";

const mimeExtension: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
};

const codexEventSchema = z.object({
  type: z.string().optional(),
  thread_id: z.string().optional(),
  message: z.string().optional(),
  error: z.object({ message: z.string().optional() }).optional(),
  usage: z.object({ input_tokens: z.number().optional(), output_tokens: z.number().optional() }).optional(),
  item: z
    .object({
      id: z.string().optional(),
      type: z.string().optional(),
      text: z.string().optional(),
      server: z.string().optional(),
      tool: z.string().optional(),
      arguments: z.unknown().optional(),
      command: z.string().optional(),
      status: z.string().optional(),
      error: z.object({ message: z.string().optional() }).nullable().optional(),
      items: z.array(z.object({ text: z.string().optional(), completed: z.boolean().optional() })).optional(),
    })
    .optional(),
});
type CodexEvent = z.infer<typeof codexEventSchema>;

function mapItemStatus(
  status: string | undefined,
  completedEvent: boolean,
  hasError: boolean,
): AgentStep["status"] {
  if (hasError || status === "failed") return "failed";
  if (completedEvent || status === "completed") return "done";
  return "running";
}

export async function runCodexAssistant(
  client: HostClient | undefined,
  parsed: ParsedAgentRequest,
  signal: AbortSignal,
  runtime: AgentRuntime,
): Promise<AgentResult> {
  const model = z.enum(codexModels).catch(codexModels[0]).parse(parsed.model);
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

  const tempImages: string[] = [];
  let child: ChildProcessWithoutNullStreams | null = null;
  let rl: ReturnType<typeof createInterface> | null = null;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const abort = () => {
    if (child && !child.killed) child.kill("SIGTERM");
  };
  signal.addEventListener("abort", abort);
  timeout = setTimeout(() => {
    timedOut = true;
    abort();
  }, 300000);

  try {
    for (const file of parsed.binaryAttachments) {
      const ext = mimeExtension[file.mediaType] ?? ".png";
      const filePath = path.join(os.tmpdir(), `nox-codex-${randomUUID()}${ext}`);
      await writeFile(filePath, Buffer.from(file.data, "base64"));
      tempImages.push(filePath);
    }

    const resumeId = resumeSessionId(parsed, sessionPrefix);

    const sharedFlags = [
      "--json",
      "--skip-git-repo-check",
      "--ignore-user-config",
      "-c",
      'sandbox_mode="read-only"',
      "-c",
      'approval_policy="never"',
      ...(parsed.webSearch ? ["-c", 'web_search="live"'] : []),
      "-m",
      model,
      ...(parsed.reasoning
        ? ["-c", `model_reasoning_effort=${JSON.stringify(parsed.reasoning)}`]
        : []),
      ...(mcpServer
        ? [
            "-c",
            `mcp_servers.${localMcpServerName}.url=${JSON.stringify(mcpServer.url)}`,
            "-c",
            `mcp_servers.${localMcpServerName}.default_tools_approval_mode="approve"`,
            "-c",
            `mcp_servers.${hostedMcpServerName}.url=${JSON.stringify(hostedMcpUrl)}`,
            "-c",
            `mcp_servers.${hostedMcpServerName}.enabled_tools=["read_me","export_to_excalidraw"]`,
            "-c",
            `mcp_servers.${hostedMcpServerName}.default_tools_approval_mode="approve"`,
          ]
        : ["--ephemeral"]),
      "-c",
      `developer_instructions=${JSON.stringify(parsed.instructions)}`,
      ...tempImages.flatMap((file) => ["-i", file]),
    ];

    const args = resumeId
      ? ["exec", "resume", ...sharedFlags, resumeId, "-"]
      : ["exec", ...sharedFlags, "-"];

    const codexBin = resolveBinary("codex");
    child = spawn(codexBin, args, {
      cwd: runtime.cwd,
      env: augmentedEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.on("error", () => {});

    const stderrChunks: string[] = [];
    child.stderr.on("data", (chunk) => {
      stderrChunks.push(chunk.toString());
      if (stderrChunks.length > 20) stderrChunks.shift();
    });

    const { steps, putStep } = createStepTracker(bridge);

    let sessionId: string | undefined = resumeId;
    let text = "";
    let usage: AgentEvent["usage"];
    let turnError: string | undefined;

    rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      let event: CodexEvent;
      try {
        const parsed = codexEventSchema.safeParse(JSON.parse(line));
        if (!parsed.success) return;
        event = parsed.data;
      } catch {
        return;
      }

      if (event.type === "thread.started" && event.thread_id) {
        sessionId = event.thread_id;
        return;
      }

      if (event.type === "turn.failed") {
        turnError = event.error?.message || "Codex failed to complete the turn.";
        return;
      }

      if (event.type === "error" && event.message) {
        turnError = event.message;
        return;
      }

      if (event.type === "turn.completed" && event.usage) {
        usage = {
          input: event.usage.input_tokens ?? 0,
          output: event.usage.output_tokens ?? 0,
        };
        bridge.emit({ usage });
        return;
      }

      if (
        (event.type === "item.started" ||
          event.type === "item.updated" ||
          event.type === "item.completed") &&
        event.item
      ) {
        const item = event.item;
        const completed = event.type === "item.completed";
        const id = item.id ?? `item:${steps.size}`;

        if (item.type === "agent_message" && typeof item.text === "string") {
          text = item.text;
          bridge.emit({ text });
          return;
        }

        if (item.type === "reasoning" && item.text?.trim()) {
          putStep({
            id,
            kind: "reasoning",
            label: "Thinking",
            detail: item.text.trim(),
            status: completed ? "done" : "running",
          });
          return;
        }

        if (item.type === "mcp_tool_call" && item.tool) {
          const hasError = Boolean(item.error?.message);
          const status = mapItemStatus(item.status, completed, hasError);
          putStep({
            id,
            kind: "tool",
            ...toolStep(parsed.tools, item.tool, item.arguments),
            ...(hasError && item.error?.message && { detail: item.error.message }),
            status,
          });
          return;
        }

        if (item.type === "command_execution" && item.command) {
          const hasError = item.status === "failed";
          putStep({
            id,
            kind: "command",
            label: "Ran command",
            detail: item.command,
            status: mapItemStatus(item.status, completed, hasError),
          });
          return;
        }

        if (item.type === "todo_list" && Array.isArray(item.items)) {
          const items = item.items
            .filter((entry) => typeof entry.text === "string")
            .map((entry) => ({
              text: entry.text!,
              completed: Boolean(entry.completed),
            }));
          if (items.length) {
            putStep({
              id,
              kind: "plan",
              label: "Plan",
              status: completed ? "done" : "running",
              items,
            });
          }
        }
      }
    });

    child.stdin.end(parsed.promptText);

    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child!.once("error", (err) => {
        const code = (err as NodeJS.ErrnoException).code;
        reject(
          new Error(
            code === "ENOENT"
              ? "Codex CLI (codex) was not found. Install it and ensure `codex` is on your PATH."
              : `Failed to start Codex: ${err.message}`,
          ),
        );
      });
      child!.once("close", (code) => resolve(code));
    });

    if (signal.aborted) throw new Error("Request stopped.");
    if (timedOut) throw new Error("Codex timed out after 5 minutes.");
    if (turnError) throw new Error(turnError);
    if (exitCode !== 0 && !text) {
      const detail = stderrChunks.join("").trim();
      throw new Error(detail || `Codex exited with code ${exitCode}.`);
    }
    if (!sessionId) throw new Error("Codex did not return a session ID.");

    return {
      text,
      threadId: sessionPrefix + sessionId,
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
    await Promise.all([
      mcpServer?.close(),
      ...tempImages.map((file) => rm(file, { force: true })),
    ]);
    bridge.cleanup("Codex turn ended.");
  }
}
