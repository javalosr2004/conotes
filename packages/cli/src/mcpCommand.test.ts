import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, test } from "node:test";
import { toolsUrlEnv } from "@conotes/runtime";

const command = process.execPath;
const args = ["--import", "tsx", join(import.meta.dirname, "bin.ts"), "mcp"];

async function refusingAddress(): Promise<string> {
  const http = createServer((_request, response) => {
    response.writeHead(404).end();
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  after(() => {
    http.close();
    http.closeAllConnections();
  });
  const address = http.address();
  if (address === null || typeof address === "string") throw new Error("port");
  return `http://127.0.0.1:${String(address.port)}/mcp/guessed`;
}

test("conotes mcp passes a request to the session's address and relays its refusal", async () => {
  const child = spawn(command, args, {
    stdio: ["pipe", "pipe", "inherit"],
    env: { ...process.env, [toolsUrlEnv]: await refusingAddress() },
  });
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" })}\n`,
  );
  const line = await new Promise<string>((resolve) => {
    child.stdout.once("data", (chunk: Buffer) => {
      resolve(chunk.toString());
    });
  });
  child.stdin.end();
  assert.deepEqual(JSON.parse(line), {
    jsonrpc: "2.0",
    id: 7,
    error: {
      code: -32000,
      message: "The CoNotes tools are not reachable from this session",
    },
  });
  await once(child, "exit");
});

test("conotes mcp exits when its input closes", async () => {
  const child = spawn(command, args, {
    stdio: ["pipe", "ignore", "inherit"],
    env: { ...process.env, [toolsUrlEnv]: await refusingAddress() },
  });
  child.stdin.end();
  const code = await new Promise((resolve) => child.once("exit", resolve));
  assert.equal(code, 0);
});

test("conotes mcp without an address explains itself and fails", async () => {
  const child = spawn(command, args, {
    stdio: ["ignore", "ignore", "pipe"],
    env: { ...process.env, [toolsUrlEnv]: "" },
  });
  let errors = "";
  child.stderr.on("data", (chunk: Buffer) => {
    errors += chunk.toString();
  });
  const code = await new Promise((resolve) => child.once("exit", resolve));
  assert.equal(code, 1);
  assert.match(errors, new RegExp(toolsUrlEnv));
});
