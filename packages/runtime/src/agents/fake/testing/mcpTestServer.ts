import { createServer, type IncomingMessage } from "node:http";
import type { McpServer } from "@agentclientprotocol/sdk";
import { z } from "zod";

export interface ToolCall {
  name: string;
  arguments: unknown;
  authorization: string | undefined;
}

export interface ToolAnswer {
  text: string;
  isError?: boolean;
}

export interface McpTestServer {
  declaration: McpServer;
  calls: ToolCall[];
  close: () => Promise<void>;
}

const requestSchema = z.looseObject({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string(),
  params: z.looseObject({}).optional(),
});

const callParamsSchema = z.looseObject({
  name: z.string(),
  arguments: z.unknown(),
});

async function bodyOf(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    if (Buffer.isBuffer(chunk)) chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function startMcpHttpServer(
  answer: (call: ToolCall) => ToolAnswer,
): Promise<McpTestServer> {
  const calls: ToolCall[] = [];
  const server = createServer((request, response) => {
    void bodyOf(request).then((body) => {
      const message = requestSchema.parse(JSON.parse(body));
      if (message.id === undefined) {
        response.writeHead(202).end();
        return;
      }
      if (message.method === "initialize") {
        response
          .writeHead(200, {
            "content-type": "application/json",
            "mcp-session-id": "mcp-1",
          })
          .end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: message.id,
              result: {
                protocolVersion: "2025-06-18",
                capabilities: { tools: {} },
                serverInfo: { name: "conotes-test", version: "0.0.0" },
              },
            }),
          );
        return;
      }
      const params = callParamsSchema.parse(message.params);
      const call = {
        name: params.name,
        arguments: params.arguments,
        authorization: request.headers.authorization,
      };
      calls.push(call);
      const { text, isError = false } = answer(call);
      const result = { content: [{ type: "text", text }], isError };
      response
        .writeHead(200, { "content-type": "text/event-stream" })
        .end(
          `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result })}\n\n`,
        );
    });
  });
  server.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The test MCP server has no port");
  }
  const { port } = address;
  return {
    declaration: {
      type: "http",
      name: "conotes",
      url: `http://127.0.0.1:${String(port)}/mcp`,
      headers: [{ name: "authorization", value: "Bearer session-1" }],
    },
    calls,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

const echoServerScript = `
const lines = require("node:readline").createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  if (message.method === "initialize") {
    send({ jsonrpc: "2.0", id: message.id, result: {
      protocolVersion: "2025-06-18", capabilities: { tools: {} },
      serverInfo: { name: "echo", version: "0.0.0" } } });
    return;
  }
  const text = message.params.name + " " + JSON.stringify(message.params.arguments);
  send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text }] } });
});
`;

export const echoStdioServer: McpServer = {
  name: "conotes",
  command: process.execPath,
  args: ["-e", echoServerScript],
  env: [],
};
