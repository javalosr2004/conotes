import type { Readable, Writable } from "node:stream";
import { finished } from "node:stream/promises";
import type { McpServer } from "@agentclientprotocol/sdk";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ErrorCode,
  isJSONRPCRequest,
} from "@modelcontextprotocol/sdk/types.js";

export const toolsUrlEnv = "CONOTES_TOOLS_URL";

export interface ToolBridge {
  command: string;
  args: string[];
}

export function bridgeServer(bridge: ToolBridge, url: string): McpServer {
  return {
    name: "conotes",
    command: bridge.command,
    args: bridge.args,
    env: [{ name: toolsUrlEnv, value: url }],
  };
}

export async function bridgeTools(
  url: string,
  input: Readable,
  output: Writable,
): Promise<void> {
  const local = new StdioServerTransport(input, output);
  const remote = new StreamableHTTPClientTransport(new URL(url));
  remote.onerror = () => undefined;
  remote.onmessage = (message) => {
    void local.send(message);
  };
  local.onmessage = (message) => {
    remote.send(message).catch(async () => {
      if (!isJSONRPCRequest(message)) return;
      await local.send({
        jsonrpc: "2.0",
        id: message.id,
        error: {
          code: ErrorCode.ConnectionClosed,
          message: "The CoNotes tools are not reachable from this session",
        },
      });
    });
  };
  await remote.start();
  await local.start();
  await finished(input).catch(() => undefined);
  await local.close();
  await remote.close();
}
