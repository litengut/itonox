import { describe, expect, it, vi } from "vitest";
import type { AgentToolSpec } from "../src/types";

vi.mock("electron", () => ({
  app: { getPath: () => "" },
}));

const { shouldAllowAntigravityPermission } = await import("../src/antigravity");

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
