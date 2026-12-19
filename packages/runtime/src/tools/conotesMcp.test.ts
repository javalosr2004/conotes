import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { McpServer } from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ConotesMcp } from "./conotesMcp";

interface Received {
  chatId: string;
  name: string;
  input: unknown;
}

async function started() {
  const received: Received[] = [];
  const mcp = await ConotesMcp.start((chatId, name, input) => {
    received.push({ chatId, name, input });
    return Promise.resolve({ text: `${chatId} ran ${name}`, isError: false });
  });
  after(() => mcp.close());
  return { mcp, received };
}

function urlOf(server: McpServer): URL {
  if (!("url" in server)) throw new Error("Expected an HTTP server");
  return new URL(server.url);
}

async function connected(server: McpServer): Promise<Client> {
  const client = new Client({ name: "conotes-test", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(urlOf(server)));
  after(() => client.close());
  return client;
}

async function textOf(
  client: Client,
  name: string,
  input: Record<string, unknown>,
): Promise<string> {
  const result = await client.callTool({ name, arguments: input });
  const content = Array.isArray(result.content) ? result.content : [];
  return content
    .flatMap((item: unknown) =>
      typeof item === "object" &&
      item !== null &&
      "text" in item &&
      typeof item.text === "string"
        ? [item.text]
        : [],
    )
    .join("\n");
}

test("each session gets its own loopback address that lists the CoNotes tools", async () => {
  const { mcp } = await started();
  const first = mcp.serverFor({ chatId: "chat-a", agent: "fake" });
  const second = mcp.serverFor({ chatId: "chat-b", agent: "fake" });
  assert.equal(first.name, "conotes");
  assert.equal(urlOf(first).hostname, "127.0.0.1");
  assert.notEqual(urlOf(first).pathname, urlOf(second).pathname);
  assert.ok(urlOf(first).pathname.length > 40);
  const { tools } = await (await connected(first)).listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), [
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
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, "object");
    assert.ok((tool.description ?? "").length > 0);
  }
  const comment = tools.find((tool) => tool.name === "comment");
  assert.deepEqual(Object.keys(comment?.inputSchema.properties ?? {}).sort(), [
    "action",
    "body",
    "find",
    "path",
    "threadId",
  ]);
  const schemaOf = (name: string) =>
    tools.find((tool) => tool.name === name)?.inputSchema;
  assert.deepEqual(schemaOf("create_job")?.required?.sort(), [
    "instructions",
    "name",
  ]);
  assert.deepEqual(Object.keys(schemaOf("create_job")?.properties ?? {}), [
    "name",
    "instructions",
    "cron",
    "timeZone",
    "webhook",
  ]);
  assert.deepEqual(Object.keys(schemaOf("update_job")?.properties ?? {}), [
    "job",
    "name",
    "instructions",
    "cron",
    "timeZone",
    "paused",
    "webhook",
  ]);
  for (const name of ["run_job", "delete_job"]) {
    assert.deepEqual(schemaOf(name)?.required, ["job"], name);
  }
  assert.match(
    tools.find((tool) => tool.name === "create_job")?.description ?? "",
    /acts as the person whose turn created the job.*same agent on this same computer/,
  );
});

test("a call reaches only the chat its address belongs to", async () => {
  const { mcp, received } = await started();
  const first = await connected(
    mcp.serverFor({ chatId: "chat-a", agent: "fake" }),
  );
  const second = await connected(
    mcp.serverFor({ chatId: "chat-b", agent: "fake" }),
  );
  assert.equal(
    await textOf(first, "show", { path: "Roadmap.md" }),
    "chat-a ran show",
  );
  assert.equal(await textOf(second, "edit_end", {}), "chat-b ran edit_end");
  assert.deepEqual(received, [
    { chatId: "chat-a", name: "show", input: { path: "Roadmap.md" } },
    { chatId: "chat-b", name: "edit_end", input: {} },
  ]);
});

test("a guessed address and the address of a replaced session are refused", async () => {
  const { mcp, received } = await started();
  const old = mcp.serverFor({ chatId: "chat-a", agent: "fake" });
  const guessed = new URL(urlOf(old));
  guessed.pathname = "/mcp/guessed";
  await assert.rejects(
    connected({
      type: "http",
      name: "conotes",
      url: guessed.href,
      headers: [],
    }),
  );
  mcp.serverFor({ chatId: "chat-a", agent: "fake" });
  await assert.rejects(connected(old));
  const answer = await fetch(urlOf(old), { method: "POST", body: "{}" });
  assert.equal(answer.status, 404);
  assert.deepEqual(received, []);
});

test("a chat's session on another agent keeps its address until its agent stops", async () => {
  const { mcp } = await started();
  const first = mcp.serverFor({ chatId: "chat-a", agent: "a" });
  mcp.serverFor({ chatId: "chat-a", agent: "b" });
  const client = await connected(first);
  assert.equal(
    await textOf(client, "show", { path: "Roadmap.md" }),
    "chat-a ran show",
  );
  mcp.forget({ agent: "a" });
  await assert.rejects(connected(first));
});

test("input that does not fit a tool is an error the agent can read", async () => {
  const { mcp, received } = await started();
  const client = await connected(
    mcp.serverFor({ chatId: "chat-a", agent: "fake" }),
  );
  const result = await client.callTool({
    name: "edit_start",
    arguments: { find: "x" },
  });
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result.content), /path/);
  assert.deepEqual(received, []);
});
