import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startServer } from "../http/startServer";
import { pageIdAt } from "../testing/testClient";
import { openTab } from "../testing/socketTab";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { homeOf } from "../testing/homeOf";

const key = "local-test-key";

async function setup(): Promise<{
  url: string;
  host: WorkspaceHost;
  close: () => Promise<void>;
}> {
  const folder = await makeWorkspace({ "Notes.md": "Hello\n" });
  const web = await mkdtemp(join(tmpdir(), "conotes-web-"));
  await writeFile(join(web, "index.html"), "<!doctype html>");
  const host = await WorkspaceHost.open(folder, { saveDelayMs: 20 });
  const server = await startServer({
    webAppFolder: web,
    host: "127.0.0.1",
    port: 0,
    home: homeOf([host]),
    key,
  });
  return {
    url: server.url,
    host,
    close: async () => {
      await server.close();
      await host.close();
    },
  };
}

test("the key link sets a cookie and sockets need it", async () => {
  const { url, close } = await setup();
  const link = await fetch(`${url}/Notes?key=${key}`, { redirect: "manual" });
  assert.equal(link.status, 302);
  assert.equal(link.headers.get("location"), "/Notes");
  const cookie = link.headers.get("set-cookie")?.split(";")[0] ?? "";
  assert.match(cookie, /^conotes_key=/);
  const wrong = await fetch(`${url}/?key=nope`, { redirect: "manual" });
  assert.equal(wrong.status, 403);
  await assert.rejects(openTab(url, null), /401/);
  await assert.rejects(openTab(url, "conotes_key=nope"), /401/);
  const tab = await openTab(url, cookie);
  assert.equal((await tab.next("workspaces.listed")).workspaces.length, 1);
  tab.close();
  await close();
});

test("two tabs edit one page live over sockets", async () => {
  const { url, host, close } = await setup();
  const cookie = `conotes_key=${key}`;
  const ana = await openTab(url, cookie);
  const ben = await openTab(url, cookie);
  const workspaceId = (await ana.next("workspaces.listed")).workspaces[0]?.id;
  const pageId = pageIdAt(host, "Notes.md");
  for (const [tab, clientId] of [
    [ana, "ana"],
    [ben, "ben"],
  ] as const) {
    tab.send({
      v: 1,
      type: "workspace.join",
      workspaceId: workspaceId ?? "",
      clientId,
    });
    assert.equal(
      (await tab.next("workspace.joined")).tree[0]?.path,
      "Notes.md",
    );
    tab.send({ v: 1, type: "page.subscribe", pageId });
    assert.equal((await tab.next("page.snapshot")).version, 0);
  }
  ana.send({
    v: 1,
    type: "page.steps",
    pageId,
    version: 0,
    clientId: "ana",
    steps: [
      {
        stepType: "replace",
        from: 6,
        to: 6,
        slice: { content: [{ type: "text", text: "!" }] },
      },
    ],
  });
  const steps = await ben.next("page.steps");
  assert.deepEqual([steps.version, steps.clientId], [0, "ana"]);
  ben.send({
    v: 1,
    type: "page.steps",
    pageId,
    version: 0,
    clientId: "ana",
    steps: [{ stepType: "replace", from: 1, to: 1 }],
  });
  assert.equal((await ben.next("error")).code, "forbidden");
  ben.send({ v: 1, type: "page.subscribe", pageId: "not-an-id" });
  assert.equal((await ben.next("error")).code, "bad-message");
  const jobId = "00000000-0000-4000-8000-000000000301";
  ben.send({
    v: 1,
    type: "job.create",
    jobId,
    chatId: "00000000-0000-4000-8000-000000000302",
    agent: { runtimeId: "box", agent: "fake" },
    name: "Digest",
    prompt: "Summarize.",
    schedule: { cron: "0  9 * * *", timeZone: "UTC" },
  });
  const refused = await ben.next("error");
  assert.deepEqual(
    [refused.code, refused.request, refused.id, refused.message],
    [
      "bad-message",
      "job.create",
      jobId,
      "schedule.cron: a schedule is five cron fields",
    ],
  );
  ben.send({ v: 9, type: "page.subscribe", pageId });
  assert.equal((await ben.next("error")).code, "unsupported-version");
  ana.send({
    v: 1,
    type: "presence.update",
    pageId,
    version: 1,
    selection: { anchor: 2, head: 2 },
  });
  const presence = await ben.next("presence.changed");
  assert.deepEqual(
    presence.peers.map((peer) => peer.clientId),
    ["ana"],
  );
  ana.close();
  assert.deepEqual((await ben.next("presence.changed")).peers, []);
  assert.equal(host.liveDoc(pageId)?.textContent, "Hello!");
  ben.close();
  await close();
});

test("a caret is placed at the version it was sent from and moves with later edits", async () => {
  const { url, host, close } = await setup();
  const cookie = `conotes_key=${key}`;
  const ana = await openTab(url, cookie);
  const ben = await openTab(url, cookie);
  const workspaceId = (await ana.next("workspaces.listed")).workspaces[0]?.id;
  const pageId = pageIdAt(host, "Notes.md");
  for (const [tab, clientId] of [
    [ana, "ana"],
    [ben, "ben"],
  ] as const) {
    tab.send({ v: 1, type: "workspace.join", workspaceId, clientId });
    await tab.next("workspace.joined");
    tab.send({ v: 1, type: "page.subscribe", pageId });
    await tab.next("page.snapshot");
  }
  const insert = (version: number, text: string) => ({
    v: 1,
    type: "page.steps",
    pageId,
    version,
    clientId: "ben",
    steps: [
      {
        stepType: "replace",
        from: 1,
        to: 1,
        slice: { content: [{ type: "text", text }] },
      },
    ],
  });
  const heads = (message: {
    peers: { clientId: string; selection: { head: number } | null }[];
  }) =>
    Object.fromEntries(
      message.peers.map((peer) => [peer.clientId, peer.selection?.head]),
    );
  ben.send(insert(0, "Hey "));
  await ana.next("page.steps");
  ana.send({
    v: 1,
    type: "presence.update",
    pageId,
    version: 0,
    selection: { anchor: 6, head: 6 },
  });
  assert.deepEqual(heads(await ben.next("presence.changed")), { ana: 10 });
  await ana.next("presence.changed");
  ben.send(insert(1, "X"));
  ben.send({
    v: 1,
    type: "presence.update",
    pageId,
    version: 2,
    selection: { anchor: 2, head: 2 },
  });
  assert.deepEqual(heads(await ana.next("presence.changed")), {
    ana: 11,
    ben: 2,
  });
  ana.close();
  ben.close();
  await close();
});

test("a refused job request names the job it was about", async () => {
  const { url, close } = await setup();
  const tab = await openTab(url, `conotes_key=${key}`);
  const workspaceId = (await tab.next("workspaces.listed")).workspaces[0]?.id;
  tab.send({
    v: 1,
    type: "workspace.join",
    workspaceId: workspaceId ?? "",
    clientId: "ana",
  });
  await tab.next("workspace.joined");
  const jobId = "00000000-0000-4000-8000-000000000101";
  tab.send({
    v: 1,
    type: "job.create",
    jobId,
    chatId: "00000000-0000-4000-8000-000000000102",
    agent: { runtimeId: "nowhere", agent: "fake" },
    name: "Digest",
    prompt: "Summarize.",
    schedule: null,
  });
  const refused = await tab.next("error");
  assert.equal(refused.request, "job.create");
  assert.equal(refused.id, jobId);
  tab.close();
  await close();
});
