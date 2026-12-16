import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { McpServer } from "@agentclientprotocol/sdk";
import { z } from "zod";

export interface ToolResult {
  isError: boolean;
  text: string;
}

const mcpProtocolVersion = "2025-06-18";

const responseSchema = z.looseObject({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.number(), z.string()]),
  result: z.unknown().optional(),
  error: z.looseObject({ message: z.string() }).optional(),
});

const toolResultSchema = z.looseObject({
  content: z.array(
    z.union([
      z.looseObject({ type: z.literal("text"), text: z.string() }),
      z.looseObject({ type: z.string() }),
    ]),
  ),
  isError: z.boolean().optional(),
});

type Response = z.infer<typeof responseSchema>;

function request(id: number, method: string, params: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

const initialize = request(1, "initialize", {
  protocolVersion: mcpProtocolVersion,
  capabilities: {},
  clientInfo: { name: "conotes-fake-agent", version: "0.0.0" },
});
const initialized = JSON.stringify({
  jsonrpc: "2.0",
  method: "notifications/initialized",
});

function toolResult(response: Response): ToolResult {
  if (response.error !== undefined) {
    return { isError: true, text: response.error.message };
  }
  const result = toolResultSchema.parse(response.result);
  const text = result.content
    .flatMap((item) =>
      "text" in item && typeof item.text === "string" ? [item.text] : [],
    )
    .join("\n");
  return { isError: result.isError === true, text };
}

function responseIn(body: string, id: number): Response {
  const candidates = body.trimStart().startsWith("{")
    ? [body]
    : body
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trim());
  for (const candidate of candidates) {
    const parsed = responseSchema.safeParse(JSON.parse(candidate));
    if (parsed.success && parsed.data.id === id) return parsed.data;
  }
  throw new Error(`No answer to MCP request ${String(id)}`);
}

async function callOverHttp(
  url: string,
  headers: Record<string, string>,
  call: string,
): Promise<ToolResult> {
  const post = (body: string, session: string | null) =>
    fetch(url, {
      method: "POST",
      headers: {
        ...headers,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": mcpProtocolVersion,
        ...(session === null ? {} : { "mcp-session-id": session }),
      },
      body,
    });
  const opened = await post(initialize, null);
  responseIn(await opened.text(), 1);
  const session = opened.headers.get("mcp-session-id");
  await (await post(initialized, session)).text();
  const answered = await post(call, session);
  return toolResult(responseIn(await answered.text(), 2));
}

async function callOverStdio(
  command: string,
  args: string[],
  env: Record<string, string>,
  call: string,
): Promise<ToolResult> {
  const child = spawn(command, args, {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "inherit"],
  });
  try {
    const lines = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]();
    const answer = async (id: number): Promise<Response> => {
      for (;;) {
        const next = await lines.next();
        if (next.done === true) throw new Error("The MCP server exited");
        const parsed = responseSchema.safeParse(JSON.parse(next.value));
        if (parsed.success && parsed.data.id === id) return parsed.data;
      }
    };
    child.stdin.write(`${initialize}\n`);
    await answer(1);
    child.stdin.write(`${initialized}\n${call}\n`);
    return toolResult(await answer(2));
  } finally {
    child.kill();
  }
}

export async function callMcpTool(
  server: McpServer,
  tool: string,
  input: unknown,
): Promise<ToolResult> {
  const call = request(2, "tools/call", { name: tool, arguments: input });
  const pairs = (items: { name: string; value: string }[]) =>
    Object.fromEntries(items.map((item) => [item.name, item.value]));
  if ("url" in server) {
    if (server.type === "sse") throw new Error("The fake agent has no SSE");
    return callOverHttp(server.url, pairs(server.headers), call);
  }
  return callOverStdio(server.command, server.args, pairs(server.env), call);
}
