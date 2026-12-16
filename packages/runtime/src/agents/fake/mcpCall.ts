import type { McpServer } from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";

export interface ToolResult {
  isError: boolean;
  text: string;
}

export async function callMcpTool(
  server: McpServer,
  tool: string,
  input: Record<string, unknown>,
): Promise<ToolResult> {
  if (!("url" in server) || server.type !== "http") {
    throw new Error("The fake agent speaks MCP over HTTP only");
  }
  const headers = Object.fromEntries(
    server.headers.map((header) => [header.name, header.value]),
  );
  const client = new Client({ name: "conotes-fake-agent", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(server.url), {
      requestInit: { headers },
    }),
  );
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
