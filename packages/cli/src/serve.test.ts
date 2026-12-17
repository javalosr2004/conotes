import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { serverMessageSchema } from "@conotes/protocol";
import { sourceToolBridge } from "@conotes/runtime";
import type { ServerMessage } from "@conotes/protocol";
import { WebSocket } from "ws";
import { serve, serveHome } from "./serve";
import { localKeyFrom } from "./testing/localKey";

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
  const key = await localKeyFrom(server.openLink());
  const socket = new WebSocket(`${server.url.replace("http", "ws")}/socket`);
  socket.once("open", () => {
    socket.send(JSON.stringify({ v: 1, type: "local.key", key }));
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

test("in local mode an empty folder deleted in another program leaves the page tree", async () => {
  const { folder, web, home } = await workspace();
  await mkdir(join(folder, "Drafts"));
  const server = await serve({
    folder,
    port: 0,
    webAppFolder: web,
    home,
    toolBridge: sourceToolBridge(),
  });
  const key = await localKeyFrom(server.openLink());
  const socket = new WebSocket(`${server.url.replace("http", "ws")}/socket`);
  socket.once("open", () => {
    socket.send(JSON.stringify({ v: 1, type: "local.key", key }));
  });
  const messages: ServerMessage[] = [];
  socket.on("message", (data) => {
    if (Buffer.isBuffer(data)) {
      messages.push(serverMessageSchema.parse(JSON.parse(data.toString())));
    }
  });
  const listed = await waitFor(messages, "workspaces.listed");
  socket.send(
    JSON.stringify({
      v: 1,
      type: "workspace.join",
      workspaceId: listed.workspaces[0]?.id,
      clientId: "tab",
    }),
  );
  const joined = await waitFor(messages, "workspace.joined");
  assert.ok(joined.tree.some((entry) => entry.path === "Drafts"));
  await rm(join(folder, "Drafts"), { recursive: true });
  const changed = await waitFor(messages, "tree.changed");
  assert.deepEqual(changed.changes[0], { kind: "removed", path: "Drafts" });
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
      import.meta.resolve("tsx"),
      join(import.meta.dirname, "bin.ts"),
      "serve",
      folder,
      "--port",
      "0",
      "--no-open",
    ],
    {
      stdio: ["ignore", "ignore", "pipe"],
      cwd: home,
      env: { ...process.env, CONOTES_HOME: join(home, "elsewhere") },
    },
  );
  let errors = "";
  child.stderr.on("data", (chunk: Buffer) => {
    errors += chunk.toString();
  });
  const code = await new Promise((resolve) => child.once("exit", resolve));
  assert.equal(code, 1);
  assert.match(
    errors,
    /Another CoNotes \(process \d+\) has this workspace open/,
  );
  await server.close();
});

async function runUntil(
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
  done: RegExp,
): Promise<{ output: string; errors: string }> {
  const child = spawn(
    process.execPath,
    [
      "--import",
      import.meta.resolve("tsx"),
      join(import.meta.dirname, "bin.ts"),
      ...args,
    ],
    { ...options, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  let errors = "";
  child.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    errors += chunk.toString();
  });
  const ended = { yes: false };
  const exited = new Promise((resolve) => {
    child.once("exit", () => {
      ended.yes = true;
      resolve(null);
    });
  });
  const deadline = Date.now() + 10_000;
  while (!ended.yes && !done.test(output) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  child.kill("SIGTERM");
  await exited;
  return { output, errors };
}

test("a team server prints its setup link once and keeps quiet about SQLite", async () => {
  const { home } = await workspace();
  const { output, errors } = await runUntil(
    ["serve", "--team", join(home, "team"), "--port", "0"],
    {
      cwd: home,
      env: { ...process.env, CONOTES_SETUP_CODE: "from-the-host-dashboard" },
    },
    /setup#/,
  );
  assert.match(output, /\/setup#from-the-host-dashboard\n/);
  assert.doesNotMatch(errors, /ExperimentalWarning/);
});

test("conotes with no command opens the home, or the nearest workspace it runs in, and says how to stop", async () => {
  const { folder, home: given } = await workspace();
  const home = await realpath(given);
  const plain = await runUntil(
    ["--port", "0", "--no-open"],
    { cwd: folder, env: { ...process.env, CONOTES_HOME: home } },
    /Ctrl-C/,
  );
  assert.match(
    plain.output,
    /^CoNotes is running\nOpen http:\/\/127\.0\.0\.1:\d+\/#open=[\w-]{32}\nPress Ctrl-C to stop\nCoNotes stopped\n$/,
  );
  assert.equal(await stat(join(folder, ".conotes")).catch(() => null), null);
  await mkdir(join(folder, ".conotes"));
  await writeFile(
    join(folder, ".conotes", "workspace.json"),
    JSON.stringify({
      id: "9b2f7c0e-3d4a-4f6b-8a1c-2e5d7f9a0b11",
      name: "Notes",
      formatVersion: 2,
    }),
  );
  const below = join(folder, "Beds", "North");
  await mkdir(below, { recursive: true });
  const inside = await runUntil(
    ["--port", "0", "--no-open"],
    { cwd: below, env: { ...process.env, CONOTES_HOME: home } },
    /Ctrl-C/,
  );
  assert.match(
    inside.output,
    /^CoNotes is serving ~\/Notes\nOpen http:\/\/127\.0\.0\.1:\d+\/w\/9b2f7c0e-3d4a-4f6b-8a1c-2e5d7f9a0b11#open=[\w-]{32}\nPress Ctrl-C to stop\n/,
  );
  const help = await runUntil(
    ["--help"],
    { cwd: tmpdir(), env: process.env },
    /Usage/,
  );
  assert.match(help.output, /anywhere else it shows your\s+workspaces/);
});

test("conotes open prints a new single-use link to the running app, or says it is not running", async () => {
  const { web, home } = await workspace();
  const env = { ...process.env, CONOTES_HOME: home };
  const stopped = await runUntil(
    ["open", "--no-open"],
    { cwd: home, env },
    /never/,
  );
  assert.match(stopped.errors, /CoNotes is not running on this computer/);
  const app = await serveHome({
    port: 0,
    webAppFolder: web,
    home,
    toolBridge: sourceToolBridge(),
  });
  const links: string[] = [];
  for (const run of [1, 2]) {
    const opened = await runUntil(
      ["open", "--no-open"],
      { cwd: home, env },
      /\n/,
    );
    const link = /^Open (\S+)\n$/.exec(opened.output)?.[1] ?? "";
    assert.match(
      link,
      /^http:\/\/127\.0\.0\.1:\d+\/#open=[\w-]{32}$/,
      String(run),
    );
    links.push(link);
  }
  assert.notEqual(links[0], links[1]);
  const key = await localKeyFrom(links[0] ?? "");
  await assert.rejects(localKeyFrom(links[0] ?? ""));
  assert.equal(await localKeyFrom(links[1] ?? ""), key);
  await app.close();
  const after = await runUntil(
    ["open", "--no-open"],
    { cwd: home, env },
    /never/,
  );
  assert.match(after.errors, /CoNotes is not running on this computer/);
});

test("starting conotes while it runs points to the running app, and hands it the folder to open", async () => {
  const { web, home: given } = await workspace();
  const home = await realpath(given);
  const app = await serveHome({
    port: 0,
    webAppFolder: web,
    home,
    toolBridge: sourceToolBridge(),
  });
  const again = await runUntil(
    ["--port", "0", "--no-open"],
    { cwd: home, env: { ...process.env, CONOTES_HOME: home } },
    /never/,
  );
  assert.match(
    again.output,
    /^CoNotes is already running on this computer\nOpen http:\/\/127\.0\.0\.1:\d+\/#open=[\w-]{32}\n$/,
  );
  assert.equal(again.errors, "");
  const handed = await runUntil(
    ["serve", join(home, "Notes"), "--no-open"],
    { cwd: home, env: { ...process.env, CONOTES_HOME: home } },
    /never/,
  );
  const opened = /\/w\/([\w-]{36})#open=[\w-]{32}\n$/.exec(handed.output)?.[1];
  assert.match(
    handed.output,
    /^Opened ~\/Notes in the CoNotes already running on this computer\nOpen http:\/\/127\.0\.0\.1:\d+\/w\/[\w-]{36}#open=[\w-]{32}\n$/,
  );
  assert.equal(handed.errors, "");
  assert.notEqual(await app.runtimeOf(opened ?? ""), null);
  await app.close();
});

test("a port taken by another program is named, with how to pick another", async () => {
  const { home } = await workspace();
  const other = createServer();
  await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
  const address = other.address();
  const port =
    typeof address === "object" && address !== null ? address.port : 0;
  const taken = await runUntil(
    ["--port", String(port), "--no-open"],
    { cwd: home, env: { ...process.env, CONOTES_HOME: home } },
    /never/,
  );
  assert.equal(
    taken.errors,
    `Another program is using port ${String(port)}. Start CoNotes on another port with --port <number>\n`,
  );
  other.close();
});

test("a folder that cannot be served falls back to the home without claiming to serve it", async () => {
  const { home } = await workspace();
  const missing = await runUntil(
    ["serve", join(home, "missing"), "--port", "0", "--no-open"],
    { cwd: home, env: { ...process.env, CONOTES_HOME: home } },
    /#open=[\w-]{32}\n/,
  );
  assert.equal(missing.errors, "That folder does not exist\n");
  assert.match(missing.output, /^CoNotes is running\nOpen /);
});

test("conotes open leaves the browser alone when its output is not a terminal", async () => {
  const { web, home } = await workspace();
  const stubs = join(home, "stubs");
  await mkdir(stubs);
  const opened = join(home, "opened");
  for (const name of ["open", "xdg-open"]) {
    await writeFile(
      join(stubs, name),
      `#!/bin/sh\necho "$@" >> "${opened}"\n`,
      {
        mode: 0o755,
      },
    );
  }
  const app = await serveHome({
    port: 0,
    webAppFolder: web,
    home,
    toolBridge: sourceToolBridge(),
  });
  const env = {
    ...process.env,
    CONOTES_HOME: home,
    PATH: `${stubs}:${process.env.PATH ?? ""}`,
    CI: undefined,
  };
  const piped = await runUntil(["open"], { cwd: home, env }, /never/);
  assert.match(piped.output, /^Open http:/);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(await readFile(opened, "utf8").catch(() => null), null);
  await app.close();
});

test("--version prints the version, and an unknown option points to --help", async () => {
  const version = await runUntil(
    ["--version"],
    { cwd: tmpdir(), env: process.env },
    /never/,
  );
  assert.match(version.output, /^\d+\.\d+\.\d+\n$/);
  const unknown = await runUntil(
    ["--verbose"],
    { cwd: tmpdir(), env: process.env },
    /never/,
  );
  assert.equal(
    unknown.errors,
    "Unknown option '--verbose'. Run conotes --help for the commands.\n",
  );
});
