import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { sealSecret } from "@conotes/core";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { serverMessageSchema } from "@conotes/protocol";
import { loadConnection } from "@conotes/runtime";
import { WebSocket } from "ws";
import { Tab, turnEnded } from "./testing/agentTabs";
import { editingTeam } from "./testing/editingTeam";
import { localKeyFrom } from "./testing/localKey";
import { eventually, pairComputer } from "./testing/remoteTeam";

async function bothSides() {
  const made = await editingTeam("remote");
  const { app, team } = made;
  const openHere = async (): Promise<Tab> => {
    const key = await localKeyFrom(app.url);
    const opened = Tab.local(app.url, key, team.sockets);
    await opened.wait("workspaces.listed");
    await opened.join(team.workspaceId);
    return opened;
  };
  const here = await openHere();
  await here.subscribe("Roadmap.md");
  const runtimes = () =>
    here.of("runtimes.listed").findLast((m) => m.runtimes.length === 2)
      ?.runtimes ?? [];
  await here.until(() => (runtimes().length === 2 ? true : null), "both sides");
  const local = runtimes().find((runtime) => runtime.onlyHere);
  const remote = runtimes().find((runtime) => !runtime.onlyHere);
  assert.ok(local && remote);
  assert.equal(remote.id, made.runtime.id);
  const ask = (tab: Tab, runtimeId: string, agent: string) => {
    const chatId = randomUUID();
    const turnId = randomUUID();
    tab.send({ type: "chat.create", chatId, agent: { runtimeId, agent } });
    tab.send({ type: "chat.open", chatId });
    tab.send({ type: "chat.send", chatId, turnId, text: "Go", context: null });
    return { chatId, turnId };
  };
  return { ...made, openHere, here, local, remote, ask };
}

test("with remote on, the app shows web chats beside chats the server never sees", async () => {
  const { openHere, here, tab, local, remote, ask, team, folder } =
    await bothSides();
  const web = ask(here, remote.id, "claude");
  const own = ask(here, local.id, "reconnect");
  await Promise.all([
    turnEnded(here, web.chatId, web.turnId),
    turnEnded(here, own.chatId, own.turnId),
  ]);
  await tab.wait("chat.changed", (m) => m.chat.id === web.chatId);
  assert.doesNotMatch(JSON.stringify(tab.messages), new RegExp(own.chatId));

  const fromWeb = ask(tab, remote.id, "acp");
  await turnEnded(tab, fromWeb.chatId, fromWeb.turnId);
  await here.wait("chat.changed", (m) => m.chat.id === fromWeb.chatId);

  const host = await team.server.workspace(team.workspaceId);
  const file = join(folder, "Roadmap.md");
  await eventually(async () => {
    const saved = await readFile(join(host.folder, "Roadmap.md"), "utf8");
    return (
      saved.includes("After reconnect.") &&
      saved.split("After reconnect.").length === 2 &&
      (await readFile(file, "utf8")) === saved
    );
  }, "both agents' edits once in both copies");

  const again = await openHere();
  await again.wait("chats.listed", (m) =>
    [web.chatId, own.chatId, fromWeb.chatId].every((id) =>
      m.chats.some((chat) => chat.id === id),
    ),
  );
  again.send({
    type: "chat.setAgent",
    chatId: own.chatId,
    agent: { runtimeId: remote.id, agent: "acp" },
  });
  const refused = await again.wait("error");
  assert.equal(refused.message, "Start a new chat to use that agent");
});

test("a computer's own connection reaches only the chats that run on it", async () => {
  const { tab, remote, ask, team, pageId } = await bothSides();
  const other = await pairComputer(team, {
    agents: { slow: { scenario: { steps: [{ type: "text", text: "Hi" }] } } },
  });
  const elsewhere = { runtimeId: other.connection.runtimeId, agent: "slow" };
  const theirs = ask(tab, elsewhere.runtimeId, elsewhere.agent);
  await turnEnded(tab, theirs.chatId, theirs.turnId);

  const connection = await loadConnection(join(team.root, "home"), team.url);
  assert.ok(connection);
  const dial = (chats: boolean) => {
    const socket = new WebSocket(`${team.url.replace("http", "ws")}/socket`, {
      headers: {
        Authorization: `Bearer ${connection.token}`,
        ...(chats ? { "X-Conotes-Chats": "1" } : {}),
      },
    });
    team.sockets.add(socket);
    const seen: ServerMessage[] = [];
    let closed = false;
    let opened = false;
    socket.on("message", (data) => {
      if (Buffer.isBuffer(data))
        seen.push(serverMessageSchema.parse(JSON.parse(data.toString())));
    });
    socket.on("error", () => undefined);
    socket.on("open", () => {
      opened = true;
    });
    socket.on("close", () => {
      closed = true;
    });
    const send = (message: ClientMessage) => {
      socket.send(JSON.stringify(message));
    };
    return { send, seen, closed: () => closed, opened: () => opened };
  };
  const joining = (): ClientMessage => ({
    v: 1,
    type: "workspace.join",
    workspaceId: team.workspaceId,
    clientId: randomUUID(),
  });
  const own = dial(true);
  await eventually(own.opened, "the connection");
  own.send(joining());
  await eventually(
    () => own.seen.some((m) => m.type === "jobs.listed"),
    "the workspace",
  );
  const chatId = randomUUID();
  const refused: ClientMessage[] = [
    { v: 1, type: "chat.create", chatId, agent: elsewhere },
    { v: 1, type: "chat.open", chatId: theirs.chatId },
    {
      v: 1,
      type: "chat.send",
      chatId: theirs.chatId,
      turnId: randomUUID(),
      text: "Go",
      context: null,
    },
    {
      v: 1,
      type: "comment.create",
      pageId,
      threadId: randomUUID(),
      commentId: randomUUID(),
      anchor: { quote: "Ship the editor.", before: "", after: "" },
      body: "Go",
      toAgent: { agent: elsewhere },
    },
    {
      v: 1,
      type: "comment.create",
      pageId,
      threadId: randomUUID(),
      commentId: randomUUID(),
      anchor: { quote: "Ship the editor.", before: "", after: "" },
      body: "Go",
      toAgent: { chatId: theirs.chatId },
    },
    {
      v: 1,
      type: "runtime.configure",
      runtimeId: elsewhere.runtimeId,
      change: { kind: "agent.options", agent: "slow" },
    },
    { v: 1, type: "runtime.forget", runtimeId: remote.id },
    { v: 1, type: "access.list" },
  ];
  for (const message of refused) own.send(message);
  const errors = () => own.seen.filter((m) => m.type === "error");
  await eventually(() => errors().length === refused.length, "every refusal");
  assert.ok(errors().every((m) => m.code === "forbidden"));
  assert.doesNotMatch(
    JSON.stringify(own.seen.filter((m) => m.type !== "error")),
    new RegExp(`${theirs.chatId}|${elsewhere.runtimeId}`),
  );

  const pagesOnly = dial(false);
  await eventually(pagesOnly.opened, "the page connection");
  pagesOnly.send(joining());
  await eventually(
    () => pagesOnly.seen.some((m) => m.type === "workspace.joined"),
    "the pages",
  );
  assert.ok(!pagesOnly.seen.some((m) => m.type === "chats.listed"));

  const rule = await fetch(`${team.url}/api/server/rules`, {
    method: "POST",
    headers: {
      Cookie: team.ownerCookie,
      Origin: team.url,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ remoteAgents: false }),
  });
  assert.equal(rule.status, 200);
  await eventually(own.closed, "the chats to close");
  const late = dial(true);
  await eventually(late.closed, "a new connection to be refused");
  assert.equal(late.opened(), false);
});

test("signing in on this computer frees a web chat that found the agent signed out", async () => {
  const { here, local, remote, ask } = await bothSides();
  const lockedOn = (runtimeId: string) =>
    here.messages
      .flatMap((m) =>
        m.type === "runtimes.listed"
          ? m.runtimes
          : m.type === "runtime.changed"
            ? [m.runtime]
            : [],
      )
      .findLast(({ id }) => id === runtimeId)
      ?.agents.find(({ id }) => id === "locked");
  const web = ask(here, remote.id, "locked");
  await here.until(
    () =>
      [local.id, remote.id].every(
        (id) => lockedOn(id)?.state === "needs-sign-in",
      ) && lockedOn(local.id)?.signInMethods?.length
        ? true
        : null,
    "both sides asking for sign-in",
  );
  here.send({
    type: "agent.signIn",
    runtimeId: local.id,
    agent: "locked",
    methodId: "api-key",
  });
  const requestId = await here.until(() => {
    const step = lockedOn(local.id)?.signIn?.step;
    return step?.kind === "enter" ? step.requestId : null;
  }, "this computer asking for a key");
  here.send({
    type: "agent.signInSecret",
    runtimeId: local.id,
    agent: "locked",
    requestId,
    sealed: await sealSecret(
      local.publicKey,
      local.id,
      requestId,
      JSON.stringify({ key: "sk-fake-both-sides" }),
    ),
  });
  const turn = await turnEnded(here, web.chatId, web.turnId);
  assert.equal(turn.status, "finished");
  for (const { id } of [local, remote])
    assert.equal(lockedOn(id)?.state, "ready");
});

test("a comment goes on with the current chat on whichever side it is, and each side learns its agents' models", async () => {
  const { here, tab, mate, local, remote, ask, pageId } = await bothSides();
  for (const { id } of [local, remote]) {
    const { chatId, turnId } = ask(here, id, "answer");
    await turnEnded(here, chatId, turnId);
    const threadId = randomUUID();
    here.send({
      type: "comment.create",
      pageId,
      threadId,
      commentId: randomUUID(),
      anchor: { quote: "Ship", before: "", after: "" },
      body: "Is it done?",
      toAgent: { chatId },
    });
    await mate.wait(
      "thread.changed",
      (m) => m.thread.id === threadId && m.thread.comments.length === 2,
    );
    assert.equal(
      JSON.stringify(tab.messages).includes(chatId),
      id === remote.id,
    );
    here.send({
      type: "runtime.configure",
      runtimeId: id,
      change: { kind: "agent.options", agent: "answer" },
    });
  }
  const last = ask(here, remote.id, "answer");
  await turnEnded(here, last.chatId, last.turnId);
  assert.deepEqual(here.of("error"), []);
});
