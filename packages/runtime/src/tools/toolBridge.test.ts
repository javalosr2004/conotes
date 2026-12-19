import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ConotesMcp } from "./conotesMcp";
import { bridgeTools } from "./toolBridge";

async function tools() {
  const received: string[] = [];
  const mcp = await ConotesMcp.start((chatId, name) => {
    received.push(`${chatId} ${name}`);
    return Promise.resolve({ text: `${chatId} ran ${name}`, isError: false });
  });
  after(() => mcp.close());
  return { mcp, received };
}

async function bridged(url: string) {
  const toBridge = new PassThrough();
  const fromBridge = new PassThrough();
  const bridging = bridgeTools(url, toBridge, fromBridge);
  const client = new Client({ name: "conotes-test", version: "0.0.0" });
  await client.connect(new StdioServerTransport(fromBridge, toBridge));
  after(() => client.close());
  return { client, bridging, stop: () => toBridge.end() };
}

test("the bridge lists the CoNotes tools and its calls reach only its session's chat", async () => {
  const { mcp, received } = await tools();
  mcp.serverFor({ chatId: "chat-b", agent: "fake" });
  const { client } = await bridged(
    mcp.serverFor({ chatId: "chat-a", agent: "fake" }).url,
  );
  const { tools: listed } = await client.listTools();
  assert.deepEqual(listed.map((tool) => tool.name).sort(), [
    "add_file",
    "ask",
    "comment",
    "create_from_template",
    "create_job",
    "delete_job",
    "edit_end",
    "edit_start",
    "list_chats",
    "list_jobs",
    "list_plugins",
    "list_trash",
    "move_page",
    "plugin_guide",
    "propose_plugin",
    "read_chat",
    "read_plugin",
    "restore_page",
    "run_job",
    "show",
    "trash_page",
    "update_job",
  ]);
  const result = await client.callTool({ name: "edit_end", arguments: {} });
  assert.deepEqual(result.content, [
    { type: "text", text: "chat-a ran edit_end" },
  ]);
  assert.deepEqual(received, ["chat-a edit_end"]);
});

test("through the bridge a guessed address and a replaced session's address are refused", async () => {
  const { mcp, received } = await tools();
  const old = mcp.serverFor({ chatId: "chat-a", agent: "fake" }).url;
  const guessed = new URL(old);
  guessed.pathname = "/mcp/guessed";
  await assert.rejects(bridged(guessed.href), /not reachable/);
  const { client } = await bridged(old);
  mcp.serverFor({ chatId: "chat-a", agent: "fake" });
  await assert.rejects(
    client.callTool({ name: "edit_end", arguments: {} }),
    /not reachable/,
  );
  assert.deepEqual(received, []);
});

test("the bridge stops when its input closes", async () => {
  const { mcp } = await tools();
  const { bridging, stop } = await bridged(
    mcp.serverFor({ chatId: "chat-a", agent: "fake" }).url,
  );
  stop();
  await bridging;
});
