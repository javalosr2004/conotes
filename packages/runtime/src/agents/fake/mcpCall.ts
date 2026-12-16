import type { McpServer } from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";

export interface ToolResult {
  isError: boolean;
  text: string;
}

function pairs(
  list: { name: string; value: string }[],
): Record<string, string> {
  return Object.fromEntries(list.map((item) => [item.name, item.value]));
}

function transportTo(server: McpServer): Transport {
  if (!("type" in server)) {
    return new StdioClientTransport({
      command: server.command,
      args: server.args,
      env: pairs(server.env),
    });
  }
  if (server.type !== "http") {
    throw new Error("The fake agent speaks MCP over HTTP and stdio only");
  }
  return new StreamableHTTPClientTransport(new URL(server.url), {
    requestInit: { headers: pairs(server.headers) },
  });
}

export async function callMcpTool(
  server: McpServer,
  tool: string,
  input: Record<string, unknown>,
): Promise<ToolResult> {
  const client = new Client({ name: "conotes-fake-agent", version: "0.0.0" });
  await client.connect(transportTo(server));
  try {
    const result = CallToolResultSchema.parse(
      await client.callTool({ name: tool, arguments: input }),
    );
    const text = result.content
      .flatMap((item) => (item.type === "text" ? [item.text] : []))
      .join("\n");
    return { isError: result.isError === true, text };
  } finally {
    await client.close();
  }
}
