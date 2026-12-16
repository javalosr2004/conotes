import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { serverMessageSchema } from "@conotes/protocol";
import { sourceToolBridge } from "@conotes/runtime";
import type { ServerMessage } from "@conotes/protocol";
import { WebSocket } from "ws";
import { serve } from "./serve";

async function waitFor<T extends ServerMessage["type"]>(
  messages: readonly ServerMessage[],
  type: T,
): Promise<Extract<ServerMessage, { type: T }>> {
  const isType = (
    message: ServerMessage,
  ): message is Extract<ServerMessage, { type: T }> => message.type === type;
  const deadline = Date.now() + 5000;
  for (;;) {
    const found = messages.find(isType);
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${type}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function workspace(): Promise<{
  folder: string;
  web: string;
  home: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "conotes-cli-"));
  after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "Notes");
  const web = join(root, "web");
  await mkdir(folder);
  await mkdir(web);
  await writeFile(join(folder, "Plan.md"), "# Plan\n\nFirst\n");
  await writeFile(join(web, "index.html"), "<!doctype html>");
  return { folder, web, home: root };
}

test("in local mode an edit made in another program appears live", async () => {
  const { folder, web, home } = await workspace();
  const server = await serve({
    folder,
    port: 0,
    webAppFolder: web,
    home,
    toolBridge: sourceToolBridge(),
  });
  const link = await fetch(server.link, { redirect: "manual" });
  const cookie = link.headers.get("set-cookie")?.split(";")[0] ?? "";
  const socket = new WebSocket(`${server.url.replace("http", "ws")}/socket`, {
    headers: { Cookie: cookie },
  });
  const messages: ServerMessage[] = [];
  socket.on("message", (data) => {
    if (Buffer.isBuffer(data)) {
      messages.push(serverMessageSchema.parse(JSON.parse(data.toString())));
    }
  });
  const listed = await waitFor(messages, "workspaces.listed");
  const workspaceId = listed.workspaces[0]?.id;
  socket.send(
    JSON.stringify({
      v: 1,
      type: "workspace.join",
      workspaceId,
      clientId: "tab",
    }),
  );
  const joined = await waitFor(messages, "workspace.joined");
  const pageId = joined.tree[0]?.id;
  socket.send(JSON.stringify({ v: 1, type: "page.subscribe", pageId }));
  await waitFor(messages, "page.snapshot");
  await writeFile(
    join(folder, "Plan.md"),
    "# Plan\n\nFirst\n\nFrom the agent\n",
  );
  const steps = await waitFor(messages, "page.steps");
  assert.equal(steps.clientId, "disk");
  socket.close();
  await server.close();
});

test("a second process on the same folder is refused", async () => {
  const { folder, web, home } = await workspace();
  const server = await serve({
    folder,
    port: 0,
    webAppFolder: web,
    home,
    toolBridge: sourceToolBridge(),
  });
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      join(import.meta.dirname, "bin.ts"),
      "serve",
      folder,
      "--port",
      "0",
    ],
    {
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, CONOTES_HOME: home },
    },
  );
  let errors = "";
  child.stderr.on("data", (chunk: Buffer) => {
    errors += chunk.toString();
  });
  const code = await new Promise((resolve) => child.once("exit", resolve));
  assert.equal(code, 1);
  assert.match(errors, /Another CoNotes process/);
  await server.close();
});

test("a team server prints its setup link once and keeps quiet about SQLite", async () => {
  const { home } = await workspace();
  const data = join(home, "team");
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      join(import.meta.dirname, "bin.ts"),
      "serve",
      "--team",
      data,
      "--port",
      "0",
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CONOTES_SETUP_CODE: "from-the-host-dashboard" },
    },
  );
  let output = "";
  let errors = "";
  child.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    errors += chunk.toString();
  });
  const deadline = Date.now() + 10_000;
  while (!output.includes("setup#") && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  child.kill("SIGTERM");
  await new Promise((resolve) => child.once("exit", resolve));
  assert.match(output, /\/setup#from-the-host-dashboard\n/);
  assert.doesNotMatch(errors, /ExperimentalWarning/);
});
