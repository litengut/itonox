import { randomUUID } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { app, type WebContents } from "electron";
import { z } from "zod";
import type { AgentEvent } from "./bridge";
import type { AgentStep } from "./src/notes";
import { agentInstructions, toolDetail, toolLabels } from "./agent";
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

const codexModels = [
  "gpt-6.2-sol",
  "gpt-6.2-astra",
  "gpt-6.1-terra",
  "gpt-6-sol",
  "gpt-6-luna",
] as const;
const sessionPrefix = "codex:";

const mimeExtension: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
};

type CodexEvent = {
  type?: string;
  thread_id?: string;
  message?: string;
  error?: { message?: string };
  usage?: { input_tokens?: number; output_tokens?: number };
  item?: {
    id?: string;
    type?: string;
    text?: string;
    server?: string;
    tool?: string;
    arguments?: unknown;
    command?: string;
    status?: string;
    error?: { message?: string } | null;
    items?: { text?: string; completed?: boolean }[];
  };
};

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
  sender: WebContents,
  parsed: ParsedAgentRequest,
  signal: AbortSignal,
): Promise<AgentResult> {
  const model = z.enum(codexModels).catch(codexModels[0]).parse(parsed.model);
  const bridge = createAgentBridge(sender, parsed.chatId, signal);
  const mcpServer = await startItonoxMcpServer(bridge.call);

  const tempImages: string[] = [];
  const skippedPdfs: string[] = [];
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
      if (file.mediaType === "application/pdf") {
        skippedPdfs.push(file.name);
        continue;
      }
      const ext = mimeExtension[file.mediaType] ?? ".png";
      const filePath = path.join(os.tmpdir(), `itonox-codex-${randomUUID()}${ext}`);
      await writeFile(filePath, Buffer.from(file.data, "base64"));
      tempImages.push(filePath);
    }

    const resumeId = parsed.threadId?.startsWith(sessionPrefix)
      ? parsed.threadId.slice(sessionPrefix.length)
      : undefined;

    const sharedFlags = [
      "--json",
      "--skip-git-repo-check",
      "--ignore-user-config",
      "-c",
      'sandbox_mode="read-only"',
      "-c",
      'approval_policy="never"',
      "-m",
      model,
      ...(parsed.reasoning
        ? ["-c", `model_reasoning_effort=${JSON.stringify(parsed.reasoning)}`]
        : []),
      "-c",
      `mcp_servers.${localMcpServerName}.url=${JSON.stringify(mcpServer.url)}`,
      "-c",
      `mcp_servers.${hostedMcpServerName}.url=${JSON.stringify(hostedMcpUrl)}`,
      "-c",
      `mcp_servers.${hostedMcpServerName}.enabled_tools=["read_me","export_to_excalidraw"]`,
      "-c",
      `developer_instructions=${JSON.stringify(agentInstructions)}`,
      ...tempImages.flatMap((file) => ["-i", file]),
    ];

    const args = resumeId
      ? ["exec", "resume", ...sharedFlags, resumeId, "-"]
      : ["exec", ...sharedFlags, "-"];

    const codexBin = resolveBinary("codex");
    child = spawn(codexBin, args, {
      cwd: app.getPath("userData"),
      env: augmentedEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.on("error", () => {});

    const stderrChunks: string[] = [];
    child.stderr.on("data", (chunk) => {
      stderrChunks.push(chunk.toString());
      if (stderrChunks.length > 20) stderrChunks.shift();
    });

    const steps = new Map<string, AgentStep>();
    const putStep = (step: AgentStep) => {
      steps.set(step.id, step);
      bridge.emit({ step });
    };

    let sessionId: string | undefined = resumeId;
    let text = "";
    let usage: AgentEvent["usage"];
    let turnError: string | undefined;

    rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      let event: CodexEvent;
      try {
        event = JSON.parse(line) as CodexEvent;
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
            label: toolLabels[item.tool] ?? item.tool.replace(/_/g, " "),
            detail:
              (hasError ? item.error?.message : undefined) ||
              toolDetail(item.tool, item.arguments),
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

    const promptText = skippedPdfs.length
      ? `${parsed.promptText}\n\nNote: PDF attachments (${skippedPdfs.join(", ")}) could not be sent to Codex. Let the user know if you need their contents.`
      : parsed.promptText;
    child.stdin.end(promptText);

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
      mcpServer.close(),
      ...tempImages.map((file) => rm(file, { force: true })),
    ]);
    bridge.cleanup("Codex turn ended.");
  }
}
