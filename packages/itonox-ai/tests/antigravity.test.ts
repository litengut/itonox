import { describe, expect, it, vi } from "vitest";
import type { AgentToolSpec } from "../src/types";

vi.mock("electron", () => ({
  app: { getPath: () => "" },
}));

const {
  antigravitySystemPrompt,
  mapToolUpdate,
  shouldAllowAntigravityPermission,
} = await import("../src/providers/antigravity");

const tools: AgentToolSpec[] = [
  {
    name: "find_notes",
    description: "Search notes",
    label: "Searched notes",
    inputSchema: { type: "object" },
  },
];

describe("shouldAllowAntigravityPermission", () => {
  it("allows Itonox and Excalidraw MCP calls even when ACP tags kind as execute", () => {
    expect(
      shouldAllowAntigravityPermission(
        {
          kind: "execute",
          title: "find_notes",
          rawInput: { query: "chemie" },
        },
        tools,
      ),
    ).toBe(true);

    expect(
      shouldAllowAntigravityPermission(
        {
          name: "call_mcp_tool",
          kind: "execute",
          title: "Call find_notes (itonox)",
          rawInput: {
            ServerName: "itonox",
            ToolName: "find_notes",
            Arguments: { query: "chemie" },
          },
        },
        tools,
      ),
    ).toBe(true);

    expect(
      shouldAllowAntigravityPermission(
        {
          kind: "other",
          title: "mcp__itonox__find_notes",
        },
        tools,
      ),
    ).toBe(true);

    expect(
      shouldAllowAntigravityPermission(
        {
          kind: "execute",
          title: "excalidraw_hosted / read_me",
        },
        tools,
      ),
    ).toBe(true);
  });

  it("allows reading generated MCP schema files for allowed servers", () => {
    expect(
      shouldAllowAntigravityPermission(
        {
          name: "read_file",
          kind: "read",
          rawInput: { Path: "/tmp/app/mcp/itonox/find_notes.json" },
        },
        tools,
      ),
    ).toBe(true);

    expect(
      shouldAllowAntigravityPermission(
        {
          name: "read_file",
          kind: "read",
          rawInput: { Path: "/tmp/app/mcp/itonox/../secrets.json" },
        },
        tools,
      ),
    ).toBe(false);
  });

  it("allows reading active session saved tool outputs, but not other sessions or edits", () => {
    expect(
      shouldAllowAntigravityPermission(
        {
          name: "read_file",
          kind: "read",
          rawInput: {
            Path: "/Users/me/.gemini/antigravity-cli/brain/sess-123/.system_generated/steps/2/output.txt",
          },
        },
        tools,
        { sessionId: "sess-123" },
      ),
    ).toBe(true);

    expect(
      shouldAllowAntigravityPermission(
        {
          kind: "read",
          locations: [
            {
              path: "/Users/me/.gemini/antigravity-cli/brain/sess-123/.system_generated/steps/2/output.txt",
            },
          ],
        },
        tools,
        { sessionId: "sess-123" },
      ),
    ).toBe(true);

    expect(
      shouldAllowAntigravityPermission(
        {
          name: "read_file",
          kind: "read",
          rawInput: {
            Path: "/Users/me/.gemini/antigravity-cli/brain/other-session/.system_generated/steps/2/output.txt",
          },
        },
        tools,
        { sessionId: "sess-123" },
      ),
    ).toBe(false);

    expect(
      shouldAllowAntigravityPermission(
        {
          name: "write_file",
          kind: "edit",
          rawInput: {
            Path: "/Users/me/.gemini/antigravity-cli/brain/sess-123/.system_generated/steps/2/output.txt",
          },
        },
        tools,
        { sessionId: "sess-123" },
      ),
    ).toBe(false);
  });

  it("denies shell execution, file writes, and unknown MCP servers", () => {
    expect(
      shouldAllowAntigravityPermission(
        {
          name: "run_command",
          kind: "execute",
          title: "find_notes",
          rawInput: { CommandLine: "echo find_notes" },
        },
        tools,
      ),
    ).toBe(false);

    expect(
      shouldAllowAntigravityPermission(
        {
          name: "write_file",
          kind: "edit",
          rawInput: { Path: "/tmp/app/mcp/itonox/find_notes.json" },
        },
        tools,
      ),
    ).toBe(false);

    expect(
      shouldAllowAntigravityPermission(
        {
          name: "call_mcp_tool",
          kind: "execute",
          rawInput: { ServerName: "other-server", ToolName: "find_notes" },
        },
        tools,
      ),
    ).toBe(false);
  });
});

describe("mapToolUpdate", () => {
  it("hides internal MCP schema reads and active session saved output reads", () => {
    expect(
      mapToolUpdate(
        {
          toolCallId: "t1",
          name: "read_file",
          kind: "read",
          rawInput: { Path: "/tmp/app/mcp/itonox/find_notes.json" },
          status: "completed",
        },
        tools,
        "sess-123",
      ),
    ).toBeNull();

    expect(
      mapToolUpdate(
        {
          toolCallId: "t2",
          kind: "read",
          locations: [
            {
              path: "/Users/me/.gemini/antigravity-cli/brain/sess-123/.system_generated/steps/2/output.txt",
            },
          ],
          status: "completed",
        },
        tools,
        "sess-123",
      ),
    ).toBeNull();
  });
});

describe("antigravitySystemPrompt", () => {
  it("instructs Antigravity to avoid shell commands and use read_file for internal JSON files", () => {
    const prompt = antigravitySystemPrompt("Base prompt.", { hasMcp: true });
    expect(prompt).toContain("Base prompt.");
    expect(prompt).toContain("run_command");
    expect(prompt).toContain("read_file");
  });
});
