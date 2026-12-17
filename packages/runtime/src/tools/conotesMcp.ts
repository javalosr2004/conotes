import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { McpServer as McpServerAddress } from "@agentclientprotocol/sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { conotesToolList } from "./conotesTools";
import { bridgeServer } from "./toolBridge";
import type { ToolBridge } from "./toolBridge";
import type { ToolResult } from "./conotesTools";

type CallTool = (
  chatId: string,
  name: string,
  input: unknown,
) => Promise<ToolResult>;

const pathPattern = /^\/mcp\/([\w-]{43})$/;

const longEditTools = new Set(["edit_start", "edit_end"]);

function toolServer(
  call: (name: string, input: unknown) => Promise<ToolResult>,
  longEdits: boolean,
) {
  const server = new McpServer({ name: "conotes", version: "0.0.0" });
  for (const [name, tool] of Object.entries(conotesToolList)) {
    if (!longEdits && longEditTools.has(name)) continue;
    server.registerTool(
      name,
      { description: tool.description, inputSchema: tool.input },
      async (input: object): Promise<CallToolResult> => {
        const result = await call(name, input);
        return {
          content: [{ type: "text", text: result.text }],
          isError: result.isError,
        };
      },
    );
  }
  return server;
}

export interface ToolSession {
  chatId: string;
  agent: string;
}

export class ConotesMcp {
  private readonly sessions = new Map<
    string,
    ToolSession & { longEdits: boolean }
  >();

  private constructor(
    private readonly http: Server,
    private readonly port: number,
    private readonly callTool: CallTool,
  ) {}

  static async start(callTool: CallTool): Promise<ConotesMcp> {
    const http = createServer();
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    const address = http.address();
    if (address === null || typeof address === "string") {
      throw new Error("The CoNotes tools have no port");
    }
    const mcp = new ConotesMcp(http, address.port, callTool);
    http.on("request", (request: IncomingMessage, response: ServerResponse) => {
      void mcp.answer(request, response);
    });
    return mcp;
  }

  serverFor(
    session: ToolSession,
    longEdits = true,
  ): Extract<McpServerAddress, { type: "http" }> {
    this.forget(session);
    const secret = randomBytes(32).toString("base64url");
    this.sessions.set(secret, { ...session, longEdits });
    return {
      type: "http",
      name: "conotes",
      url: `http://127.0.0.1:${String(this.port)}/mcp/${secret}`,
      headers: [],
    };
  }

  serversFor(
    agent: { streamsToolInput: boolean; speaksMcpOverHttp: boolean },
    session: ToolSession,
    bridge: ToolBridge,
  ): McpServerAddress[] {
    const server = this.serverFor(session, !agent.streamsToolInput);
    return agent.speaksMcpOverHttp
      ? [server]
      : [bridgeServer(bridge, server.url)];
  }

  forget(which: Partial<ToolSession>): void {
    for (const [secret, session] of this.sessions) {
      if (which.chatId !== undefined && which.chatId !== session.chatId) {
        continue;
      }
      if (which.agent !== undefined && which.agent !== session.agent) continue;
      this.sessions.delete(secret);
    }
  }

  async close(): Promise<void> {
    const closed = once(this.http, "close");
    this.http.close();
    this.http.closeAllConnections();
    await closed;
  }

  private async answer(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const secret = pathPattern.exec(request.url ?? "")?.[1];
    const session =
      secret === undefined ? undefined : this.sessions.get(secret);
    if (session === undefined) {
      response.writeHead(404).end();
      return;
    }
    const server = toolServer(
      (name, input) => this.callTool(session.chatId, name, input),
      session.longEdits,
    );
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
    });
    response.on("close", () => {
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(request, response);
    } catch {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  }
}
