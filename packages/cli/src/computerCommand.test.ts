import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Connection } from "@conotes/protocol";
import {
  ComputerSettings,
  joinedServerDefaults,
  newKeyPair,
  saveConnection,
} from "@conotes/runtime";

const server = "https://team.example";
const bin = join(import.meta.dirname, "bin.ts");

function connection(joined: string, workspaceName: string): Connection {
  return {
    server: joined,
    runtimeId: randomUUID(),
    token: "t".repeat(43),
    workspaceId: randomUUID(),
    workspaceName,
    owner: "Ada",
    ...newKeyPair(),
  };
}

async function joinedHome(joined = server): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "conotes-computer-"));
  after(() => rm(home, { recursive: true, force: true }));
  await saveConnection(home, connection(joined, "Acme"));
  return home;
}

function conotes(
  home: string,
  ...args: string[]
): Promise<{ code: number | null; out: string; errors: string }> {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", bin, "computer", ...args],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CONOTES_HOME: home },
    },
  );
  let out = "";
  let errors = "";
  child.stdout.on("data", (chunk: Buffer) => {
    out += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    errors += chunk.toString();
  });
  return new Promise((resolve) => {
    child.once("exit", (code) => {
      resolve({ code, out, errors });
    });
  });
}

async function until(check: () => boolean): Promise<void> {
  for (let tries = 0; !check(); tries += 1) {
    assert.ok(tries < 100, "the running settings never changed");
    await sleep(50);
  }
}

test("conotes computer changes what a joined server may do, and a running CoNotes picks it up", async () => {
  const home = await joinedHome();
  const running = await ComputerSettings.of(home);
  let heard = 0;
  const stop = running.onChange(() => {
    heard += 1;
  });
  after(stop);
  const listed = await conotes(home);
  assert.equal(listed.code, 0);
  assert.equal(
    listed.out,
    `${server} (Acme)\n  share        off\n  limits       on\n  permissions  ask\n  handoffs     10\n`,
  );
  const shared = await conotes(home, "share", `${server}/w/abc`, "on");
  assert.equal(shared.code, 0, shared.errors);
  assert.match(shared.out, /share {8}on/);
  await until(() => running.allowedFor(server).shared);
  assert.ok(heard > 0);
  const permissions = await conotes(home, "permissions", server, "allow-all");
  assert.equal(permissions.code, 0, permissions.errors);
  await until(
    () => running.allowedFor(server).permissionDefault === "allow-all",
  );
  const handoffs = await conotes(home, "handoffs", server, "0");
  assert.equal(handoffs.code, 0, handoffs.errors);
  await until(() => running.allowedFor(server).agentHandoffs === 0);
  assert.deepEqual(running.allowedFor(server), {
    ...joinedServerDefaults,
    shared: true,
    permissionDefault: "allow-all",
    agentHandoffs: 0,
  });
});

test("turning limits off warns and needs a yes", async () => {
  const home = await joinedHome();
  const refused = await conotes(home, "limits", server, "off");
  assert.equal(refused.code, 1);
  assert.match(refused.out, /Let members' agents run without limits\?/);
  assert.match(refused.out, /run commands, and use your agent sign-ins/);
  assert.match(refused.errors, /--yes/);
  assert.equal(
    (await ComputerSettings.of(home)).allowedFor(server).membersUnlimited,
    false,
  );
  const allowed = await conotes(home, "limits", server, "off", "--yes");
  assert.equal(allowed.code, 0, allowed.errors);
  assert.match(allowed.out, /limits {7}off/);
  const back = await conotes(home, "limits", server, "on");
  assert.equal(back.code, 0, back.errors);
  assert.doesNotMatch(back.out, /without limits/);
  assert.match(back.out, /limits {7}on/);
});

test("conotes computer refuses servers it has not joined and unknown values", async () => {
  const home = await joinedHome();
  const [unknown, wrongValue, notAddress, tooMany] = await Promise.all([
    conotes(home, "share", "https://other.example", "on"),
    conotes(home, "permissions", server, "sometimes"),
    conotes(home, "share", "ftp://nowhere", "on"),
    conotes(home, "handoffs", server, "51"),
  ]);
  assert.equal(unknown.code, 1);
  assert.match(
    unknown.errors,
    /has not joined https:\/\/other\.example\. Join it with: conotes connect/,
  );
  assert.equal(wrongValue.code, 1);
  assert.match(wrongValue.errors, /conotes computer permissions/);
  assert.equal(notAddress.code, 1);
  assert.match(notAddress.errors, /ftp:\/\/nowhere is not a server address/);
  assert.equal(tooMany.code, 1);
});

test("conotes computer takes a server the way the home shows it, without a scheme", async () => {
  const home = await joinedHome("http://127.0.0.1:4748");
  const shared = await conotes(home, "share", "127.0.0.1:4748", "on");
  assert.equal(shared.code, 0, shared.errors);
  assert.match(
    shared.out,
    /^http:\/\/127\.0\.0\.1:4748 \(Acme\)\n {2}share {8}on/,
  );
});

test("conotes computer writes nothing when there is nothing to change", async () => {
  const home = await mkdtemp(join(tmpdir(), "conotes-computer-empty-"));
  after(() => rm(home, { recursive: true, force: true }));
  const [listed, ...outcomes] = await Promise.all([
    conotes(home),
    conotes(home, "bogus"),
    conotes(home, "share", server, "on"),
  ]);
  assert.equal(listed.code, 0);
  assert.match(listed.out, /has not joined a team server/);
  assert.deepEqual(
    outcomes.map((outcome) => outcome.code),
    [1, 1],
  );
  await assert.rejects(stat(join(home, ".conotes", "runtime.json")), {
    code: "ENOENT",
  });
});

test("with two workspaces on a server, conotes computer asks which one, and changes only that one", async () => {
  const home = await joinedHome();
  const garden = connection(server, "Garden");
  const link = `${server}/w/${garden.workspaceId}`;
  await saveConnection(home, garden, link);
  const unclear = await conotes(home, "share", server, "on");
  assert.notEqual(unclear.code, 0);
  assert.match(unclear.errors, /several workspaces[^]+\(Acme\)[^]+\(Garden\)/);
  const shared = await conotes(home, "share", link, "on");
  assert.equal(shared.code, 0, shared.errors);
  const computer = await ComputerSettings.of(home);
  assert.equal(computer.allowedFor(link).shared, true);
  assert.equal(computer.allowedFor(server).shared, false);
});
