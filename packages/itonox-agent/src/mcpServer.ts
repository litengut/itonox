import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  toolDefinitions,
  type CallTool,
  type ToolArgs,
  type ToolName,
} from "./tools";

export const localMcpServerName = "itonox";
export const hostedMcpServerName = "excalidraw_hosted";
export const hostedMcpUrl = "https://mcp.excalidraw.com/mcp";

/** Turns a tool call into MCP result content (shared by the Claude SDK server and the HTTP one). */
export async function callToolForMcp(call: CallTool, name: ToolName, args: unknown) {
  try {
    const result = await call(name, args as ToolArgs[ToolName]);
    // Screenshots come back as an image the agent can inspect.
    if (result && typeof result === "object" && "__image" in result) {
      const { __image: image, ...rest } = result as {
        __image: { data: string; mimeType: string };
      };
      return {
        content: [
          {
            type: "image" as const,
            data: z.string().max(12 * 1024 * 1024).parse(image.data),
            mimeType: z.enum(["image/png", "image/jpeg"]).parse(image.mimeType),
          },
          { type: "text" as const, text: JSON.stringify(rest) },
        ],
      };
    }
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result) }],
    };
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
}

function buildMcpServer(call: CallTool) {
  const server = new McpServer({
    name: localMcpServerName,
    version: "0.1.0",
  });
  for (const name of Object.keys(toolDefinitions) as ToolName[]) {
    const def = toolDefinitions[name];
    server.tool(name, def.description, def.inputSchema, (args: unknown) =>
      callToolForMcp(call, name, args),
    );
  }
  return server;
}

export type LocalMcpServer = {
  url: string;
  close: () => Promise<void>;
};

/**
 * Starts a local-only stateless Streamable HTTP MCP server exposing all
 * Itonox tools on an ephemeral loopback port under a random secret path.
 */
export async function startItonoxMcpServer(
  call: CallTool,
): Promise<LocalMcpServer> {
  const secretPath = `/mcp/${randomUUID()}`;
  const server = http.createServer(async (req, res) => {
    const pathname = req.url?.split("?")[0];
    if (pathname !== secretPath) {
      res.writeHead(404).end("Not Found");
      return;
    }
    const mcp = buildMcpServer(call);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      void transport.close();
      void mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: {
              code: -32603,
              message:
                error instanceof Error ? error.message : String(error),
            },
            id: null,
          }),
        );
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}${secretPath}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
