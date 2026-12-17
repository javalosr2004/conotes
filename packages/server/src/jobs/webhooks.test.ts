import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { webhookPayloadLimit } from "@conotes/protocol";
import { readOrCreateKey } from "./workspaceKey";
import { startServer } from "../http/startServer";
import { FakeClock } from "../testing/fakeClock";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { homeOf } from "../testing/homeOf";

interface Hooked {
  url: string;
  client: TestClient;
  runtime: FakeRuntime;
  jobId: string;
  path: () => string;
}

async function hooked(): Promise<Hooked> {
  const folder = await makeWorkspace({ "Roadmap.md": "Ship it.\n" });
  const web = await mkdtemp(join(tmpdir(), "conotes-web-"));
  await writeFile(join(web, "index.html"), "<!doctype html>");
  const clock = new FakeClock(Date.parse("2026-12-16T07:00:00Z"));
  const host = await WorkspaceHost.open(folder, {
    saveDelayMs: 600_000,
    snapshotDelayMs: 600_000,
    clock,
  });
  const server = await startServer({
    webAppFolder: web,
    host: "127.0.0.1",
    port: 0,
    home: homeOf([host]),
    key: await readOrCreateKey(host.state),
    command: "conotes",
  });
  after(async () => {
    await server.close();
    await host.close();
    await rm(web, { recursive: true, force: true });
  });
  const runtime = await FakeRuntime.attach(host, {
    userId: "local",
    name: "You",
  });
  const client = new TestClient(host, "tab", "You");
  await client.joined;
  const jobId = randomUUID();
  await client.request({
    v: 1,
    type: "job.create",
    jobId,
    chatId: randomUUID(),
    agent: { runtimeId: runtime.id, agent: "fake" },
    name: "Triage issues",
    prompt: "File each new issue under Inbox.",
    schedule: null,
  });
  await client.request({ v: 1, type: "job.webhook", jobId, enabled: true });
  const path = (): string => client.last("job.changed")?.job.webhookPath ?? "";
  return { url: server.url, client, runtime, jobId, path };
}

function post(url: string, body: string | Buffer): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

test("a webhook call starts a run with its payload as data", async () => {
  const { url, runtime, path } = await hooked();
  assert.match(path(), /^\/hooks\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[\w-]{43}$/);
  const reply = await post(url + path(), '{"issue":42}');
  assert.equal(reply.status, 202);
  const start = await runtime.waitFor("turn.start");
  assert.deepEqual(start.input, {
    kind: "webhook",
    job: "Triage issues",
    prompt: "File each new issue under Inbox.",
    payload: '{"issue":42}',
  });
});

test("a wrong or rotated address finds nothing, and turning it off ends it", async () => {
  const { url, client, jobId, path } = await hooked();
  const first = path();
  assert.equal((await post(url + first.slice(0, -1) + "x", "{}")).status, 404);
  await client.request({ v: 1, type: "job.webhook", jobId, enabled: true });
  assert.notEqual(path(), first);
  assert.equal((await post(url + first, "{}")).status, 404);
  const current = path();
  assert.equal((await post(url + current, "{}")).status, 202);
  await client.request({ v: 1, type: "job.webhook", jobId, enabled: false });
  assert.equal(client.last("job.changed")?.job.webhookPath, null);
  assert.equal((await post(url + current, "{}")).status, 404);
});

test("webhooks take only POSTed text up to the size cap", async () => {
  const { url, path } = await hooked();
  assert.equal((await fetch(url + path())).status, 405);
  const big = "x".repeat(webhookPayloadLimit + 1);
  assert.equal((await post(url + path(), big)).status, 413);
  const binary = Buffer.from([0xff, 0xfe, 0x00, 0x80]);
  assert.equal((await post(url + path(), binary)).status, 415);
});

test("a paused job refuses its webhook, and a flood is turned away", async () => {
  const { url, client, jobId, path } = await hooked();
  await client.request({ v: 1, type: "job.pause", jobId, paused: true });
  assert.equal((await post(url + path(), "{}")).status, 409);
  await client.request({ v: 1, type: "job.pause", jobId, paused: false });
  const statuses: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    statuses.push((await post(url + path(), `{"n":${String(i)}}`)).status);
  }
  assert.deepEqual(statuses.slice(0, 11), Array<number>(11).fill(202));
  assert.deepEqual(statuses.slice(11), [429]);
});

test("guessing addresses is slowed down per client", async () => {
  const { url, path } = await hooked();
  const wrong = path().slice(0, -3) + "abc";
  const statuses: number[] = [];
  for (let i = 0; i < 22; i += 1) {
    statuses.push((await post(url + wrong, "{}")).status);
  }
  assert.equal(statuses.at(0), 404);
  assert.equal(statuses.at(-1), 429);
  assert.equal((await post(url + path(), "{}")).status, 429);
});
