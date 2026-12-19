import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { conotesHome, loadConnection } from "@conotes/runtime";
import { Tab, newChat, sendMessage, turnEnded } from "./testing/agentTabs";
import { editingTeam } from "./testing/editingTeam";
import { localKeyFrom } from "./testing/localKey";
import {
  approve,
  eventually,
  member,
  pairComputer,
  startRemoteTeam,
} from "./testing/remoteTeam";
import { WebSocket } from "ws";
import { serverIn, startHome } from "./testing/teamHome";

test("turning remote agents off on the server moves computers to local for good", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url, mode: "remote" });
  const approving = await serverIn(home, "approving");
  assert.ok(approving.state === "approving");
  await approve(team, team.ownerCookie, approving);
  const settled = async (local: boolean, remoteOff: boolean) => {
    await eventually(
      async () => {
        const server = (await home.view()).servers[0];
        return (
          server?.state === "joined" &&
          server.online &&
          (server.local ?? false) === local &&
          (server.remoteOff === "server") === remoteOff
        );
      },
      `local ${String(local)}, remote off ${String(remoteOff)}`,
    );
  };
  await settled(false, false);
  const { address } = await serverIn(home, "joined");
  const rule = (remoteAgents: boolean, cookie: string) =>
    fetch(`${team.url}/api/server/rules`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: team.url,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ remoteAgents }),
    });
  const sam = await member(team, "editor", "Sam");
  assert.equal((await rule(false, sam.cookie)).status, 403);
  await settled(false, false);

  assert.equal((await rule(false, team.ownerCookie)).status, 200);
  await settled(true, true);
  const typed = new URL(address).host;
  const remote = { server: address, mode: "remote", typed };
  const refused = await home.post("/api/home/servers/mode", remote);
  assert.equal(refused.status, 403);

  const connection = await loadConnection(home.home, address);
  assert.ok(connection);
  const status = await new Promise<number | undefined>((resolve) => {
    const socket = new WebSocket(`${team.url.replace("http", "ws")}/runtime`, {
      headers: { Authorization: `Bearer ${connection.token}` },
    });
    socket.on("error", () => undefined);
    socket.on("open", () => {
      resolve(101);
    });
    socket.on("unexpected-response", (_request, response) => {
      resolve(response.statusCode);
    });
  });
  assert.equal(status, 403);

  const late = await startHome(team);
  await late.post("/api/home/servers", { server: team.url, mode: "remote" });
  const asking = await serverIn(late, "approving");
  assert.ok(asking.state === "approving");
  await approve(team, team.ownerCookie, asking);
  await eventually(async () => {
    const server = (await late.view()).servers[0];
    return server?.state === "joined" && server.online && server.local === true;
  }, "joining as remote falls back to local");

  assert.equal((await rule(true, team.ownerCookie)).status, 200);
  await settled(true, false);
  const allowed = await home.post("/api/home/servers/mode", remote);
  assert.equal(allowed.status, 200);
  await settled(false, false);
});

test("joining as local starts local, and only an older connection is asked", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url, mode: "local" });
  const approving = await serverIn(home, "approving");
  assert.ok(approving.state === "approving");
  await approve(team, team.ownerCookie, approving);
  const joined = await serverIn(home, "joined");
  assert.ok(joined.state === "joined");
  assert.equal(joined.local, true);
  assert.equal(joined.undecided, undefined);

  const before = await pairComputer(team, { home: join(team.root, "older") });
  await before.close();
  const older = await startHome(team, join(team.root, "older"));
  const first = await serverIn(older, "joined");
  assert.ok(first.state === "joined");
  assert.equal(first.undecided, true);
  const left = await older.post("/api/home/servers/mode", {
    server: first.address,
    mode: "remote",
    typed: "",
  });
  assert.equal(left.status, 200);
  const second = await serverIn(older, "joined");
  assert.ok(second.state === "joined");
  assert.equal(second.undecided, undefined);
  assert.equal(second.local, undefined);
});

test("a company's computer keeps agents local whatever was chosen before", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = join(team.root, "company");
  const before = await pairComputer(team, { home });
  await before.close();
  const app = await startHome(team, home, { localOnly: true });
  const joined = await serverIn(app, "joined");
  assert.ok(joined.state === "joined");
  assert.equal(joined.local, true);
  assert.equal(joined.remoteOff, "computer");
  assert.equal((await app.view()).localOnly, true);
  const typed = new URL(joined.address).host;
  const switched = await app.post("/api/home/servers/mode", {
    server: joined.address,
    mode: "remote",
    typed,
  });
  assert.equal(switched.status, 403);
  const again = { server: team.url, mode: "remote" };
  assert.equal((await app.post("/api/home/servers", again)).status, 403);
});

const names = (folder: string): Promise<string[]> =>
  readdir(folder).catch(() => []);

test("a computer switches between local and remote without losing or sending chats", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url, mode: "remote" });
  const approving = await serverIn(home, "approving");
  assert.ok(approving.state === "approving");
  await approve(team, team.ownerCookie, approving);
  const joined = async () => {
    const server = await serverIn(home, "joined");
    assert.ok(server.state === "joined");
    return server;
  };
  const { address, runtimeId } = await joined();
  const mode = (body: object) =>
    home.post("/api/home/servers/mode", { server: address, ...body });
  const share = await home.post("/api/home/servers/settings", {
    server: address,
    settings: { shared: true, membersUnlimited: true },
  });
  assert.equal(share.status, 200);

  assert.equal((await mode({ mode: "local" })).status, 200);
  const local = await joined();
  assert.equal(local.local, true);
  assert.equal(local.settings.shared, false);
  assert.equal(local.settings.membersUnlimited, false);

  const openTab = async () => {
    const key = await localKeyFrom(home.app.url);
    const tab = Tab.local(home.app.url, key, team.sockets);
    await tab.wait("workspaces.listed");
    await tab.join(team.workspaceId);
    return tab;
  };
  const tab = await openTab();
  const runtime = await home.app.runtimeOf(team.workspaceId);
  assert.ok(runtime);
  const chatId = await newChat(tab, { runtime }, "agent");
  await turnEnded(tab, chatId, sendMessage(tab, chatId, "Keep this here"));

  const folder = (await loadConnection(home.home, address))?.folder;
  assert.ok(folder);
  const here = join(conotesHome(home.home), "local", runtimeId, ".conotes");
  const chatFile = `${chatId}.jsonl`;
  const nowhereElse = async () => {
    assert.ok((await names(join(here, "chats"))).includes(chatFile));
    for (const root of [folder, team.folder])
      assert.ok(
        !(await names(join(root, ".conotes", "chats"))).includes(chatFile),
      );
  };
  await nowhereElse();

  for (const typed of ["", "example.com", "yes"]) {
    const refused = await mode({ mode: "remote", typed });
    assert.equal(refused.status, 400);
  }
  assert.equal((await mode({ mode: "remote" })).status, 400);
  assert.equal((await joined()).local, true);

  const typed = new URL(address).host;
  assert.equal((await mode({ mode: "remote", typed })).status, 200);
  const remote = await joined();
  assert.equal(remote.local, undefined);
  assert.equal(remote.settings.shared, false);
  await eventually(
    async () => (await joined()).online,
    "the computer online again",
  );
  await access(join(folder, "Plan.md"));
  await nowhereElse();

  assert.equal((await mode({ mode: "local" })).status, 200);
  const again = await openTab();
  const listed = await again.wait("chats.listed");
  assert.deepEqual(
    listed.chats.map((chat) => chat.id),
    [chatId],
  );
});

test("a web job waits while its computer is local, and a local job keeps running in both", async () => {
  const { app, team, tab, folder, runtime } = await editingTeam("remote");
  const openHere = async () => {
    const key = await localKeyFrom(app.url);
    const opened = Tab.local(app.url, key, team.sockets);
    await opened.wait("workspaces.listed");
    await opened.join(team.workspaceId);
    return opened;
  };
  const switchTo = async (mode: "local" | "remote") => {
    const key = await localKeyFrom(app.url);
    const answer = await fetch(`${app.url}/api/home/servers/mode`, {
      method: "POST",
      headers: { "X-CoNotes-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        server: team.url,
        mode,
        ...(mode === "remote" ? { typed: new URL(team.url).host } : {}),
      }),
    });
    assert.equal(answer.status, 200);
  };
  const addJob = (from: Tab, runtimeId: string) => {
    const job = { jobId: randomUUID(), chatId: randomUUID() };
    from.send({
      type: "job.create",
      ...job,
      agent: { runtimeId, agent: "answer" },
      name: `Digest ${job.jobId.slice(0, 8)}`,
      prompt: "Summarize",
      schedule: null,
    });
    return job;
  };
  const runs = async (from: Tab, { jobId, chatId }: typeof web) => {
    const turnId = randomUUID();
    from.send({ type: "job.runNow", jobId, turnId });
    from.send({ type: "chat.open", chatId });
    return (await turnEnded(from, chatId, turnId)).status;
  };
  const here = await openHere();
  const local = here
    .of("runtimes.listed")
    .flatMap((m) => m.runtimes)
    .find((item) => item.onlyHere);
  assert.ok(local);
  const web = addJob(here, runtime.id);
  const own = addJob(here, local.id);
  for (const { jobId } of [web, own])
    await here.wait("job.changed", (m) => m.job.id === jobId);
  assert.deepEqual(await Promise.all([runs(here, web), runs(here, own)]), [
    "finished",
    "finished",
  ]);
  assert.ok(!JSON.stringify(tab.messages).includes(own.jobId));

  await switchTo("local");
  await tab.wait("runtime.changed", (m) => m.runtime.agents.length === 0);
  const waiting = randomUUID();
  tab.send({ type: "chat.open", chatId: web.chatId });
  tab.send({ type: "job.runNow", jobId: web.jobId, turnId: waiting });
  await tab.wait(
    "chat.changed",
    (m) => m.chat.id === web.chatId && m.chat.status === "queued",
  );
  const kept = await openHere();
  assert.equal(await runs(kept, own), "finished");
  assert.notEqual(
    tab.of("chat.changed").findLast((m) => m.chat.id === web.chatId)?.chat
      .status,
    "running",
  );
  await access(join(folder, "Roadmap.md"));

  await switchTo("remote");
  assert.equal((await turnEnded(tab, web.chatId, waiting)).status, "finished");
});
