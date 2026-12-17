import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { sessionSchema } from "@conotes/protocol";
import { fakeScenarios } from "@conotes/runtime";
import { requestBackup } from "@conotes/server";
import { serveTeam } from "./serve";
import type { Tab } from "./testing/agentTabs";
import { sendMessage, turnEnded } from "./testing/agentTabs";
import {
  member,
  pairComputer,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";

async function typeOne(
  tab: Tab,
  pageId: string,
  version: number,
): Promise<number> {
  tab.send({
    type: "page.steps",
    pageId,
    version,
    clientId: tab.clientId,
    steps: [
      {
        stepType: "replace",
        from: 1,
        to: 1,
        slice: { content: [{ type: "text", text: "x" }] },
      },
    ],
  });
  await tab.wait(
    "page.steps",
    (message) =>
      message.pageId === pageId &&
      message.clientId === tab.clientId &&
      message.version === version,
  );
  return version + 1;
}

function headingOf(tab: Tab, pageId: string): string {
  const snapshot = tab.of("page.snapshot").find((m) => m.pageId === pageId);
  return JSON.stringify(snapshot?.doc ?? null);
}

test("a backup taken mid-edit restores to a working, consistent server", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n\nFirst line.\n" });
  await member(team, "editor", "Bea");
  const computer = await pairComputer(team, {
    agents: { claude: { scenario: fakeScenarios.reply } },
  });
  const ana = await teamTab(team, team.ownerCookie);
  const pageId = await ana.subscribe("Plan.md");
  const threadId = randomUUID();
  ana.send({
    type: "comment.create",
    pageId,
    threadId,
    commentId: randomUUID(),
    anchor: { quote: "First line.", before: "", after: "" },
    body: "Keep this.",
    toAgent: null,
  });
  await ana.wait("thread.changed", (message) => message.thread.id === threadId);
  const chatId = randomUUID();
  ana.send({
    type: "chat.create",
    chatId,
    agent: { runtimeId: computer.connection.runtimeId, agent: "claude" },
  });
  await ana.wait("chat.changed", (message) => message.chat.id === chatId);
  ana.send({ type: "chat.open", chatId });
  await ana.wait("chat.opened", (message) => message.chatId === chatId);
  const turnId = sendMessage(ana, chatId);
  assert.equal((await turnEnded(ana, chatId, turnId)).status, "finished");
  let version =
    ana.of("page.snapshot").find((m) => m.pageId === pageId)?.version ?? 0;
  version = await typeOne(ana, pageId, version);
  ana.send({ type: "page.unsubscribe", pageId });
  ana.send({ type: "history.list", pageId });
  await ana.wait("history.listed", (message) => message.entries.length > 0);
  await ana.subscribe("Plan.md");
  version =
    ana.of("page.snapshot").findLast((m) => m.pageId === pageId)?.version ??
    version;

  const dataFolder = join(team.root, "data");
  const target = join(team.root, "backups", "today");
  const stopTyping = new AbortController();
  let typed = 0;
  const typingDone = (async () => {
    while (!stopTyping.signal.aborted) {
      version = await typeOne(ana, pageId, version);
      typed += 1;
    }
  })();
  while (typed < 5) await new Promise((resolve) => setTimeout(resolve, 5));
  const typedBefore = typed;
  await requestBackup(dataFolder, target);
  const typedAfter = typed + 1;
  stopTyping.abort();
  await typingDone;

  assert.equal((await stat(target)).mode & 0o777, 0o700);
  assert.equal((await stat(join(target, "conotes.db"))).mode & 0o777, 0o600);
  assert.equal((await stat(join(target, "secret"))).mode & 0o777, 0o600);
  const copied = join(target, "workspaces", team.workspaceId);
  assert.ok(!(await readdir(join(copied, ".conotes"))).includes("lock"));

  const restored = await serveTeam({
    dataFolder: target,
    webAppFolder: join(team.root, "web"),
    host: "127.0.0.1",
    port: 0,
  });
  try {
    assert.equal(restored.setupLink, null);
    const restoredTeam = { ...team, url: restored.url };
    const session = await fetch(`${restored.url}/api/session`, {
      headers: { Cookie: team.ownerCookie },
    });
    assert.equal(sessionSchema.parse(await session.json()).kind, "user");
    const signIn = await fetch(`${restored.url}/api/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "bea@example.com",
        password: "a long password",
      }),
    });
    assert.equal(signIn.status, 200);

    const again = await teamTab(restoredTeam, team.ownerCookie);
    again.send({ type: "page.subscribe", pageId });
    const threads = await again.wait(
      "threads.listed",
      (message) => message.pageId === pageId,
    );
    assert.deepEqual(
      threads.threads.map((thread) => thread.id),
      [threadId],
    );
    const heading = headingOf(again, pageId);
    const xs = /"text":"(x*)Plan"/.exec(heading)?.[1]?.length ?? -1;
    assert.ok(
      xs >= typedBefore + 1 && xs <= typedAfter + 1,
      `${String(xs)} typed, between ${String(typedBefore + 1)} and ${String(typedAfter + 1)}`,
    );
    assert.equal(again.of("page.conflicts").length, 0);
    again.send({ type: "history.list", pageId });
    await again.wait("history.listed", (message) => message.entries.length > 0);
    const listed = await again.wait("chats.listed");
    assert.ok(listed.chats.some((chat) => chat.id === chatId));
    again.send({ type: "chat.open", chatId });
    const opened = await again.wait(
      "chat.opened",
      (message) => message.chatId === chatId,
    );
    assert.match(JSON.stringify(opened.events), /a streamed/);
  } finally {
    for (const socket of team.sockets) {
      if (socket.url.startsWith(restored.url.replace("http", "ws"))) {
        socket.terminate();
      }
    }
    await restored.close();
  }
});

test("a backup never writes into the data folder or a folder that holds files", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const dataFolder = join(team.root, "data");
  await assert.rejects(
    requestBackup(dataFolder, dataFolder),
    /outside the data folder/,
  );
  await assert.rejects(
    requestBackup(dataFolder, join(team.folder, "backup")),
    /outside the data folder/,
  );
  await assert.rejects(
    requestBackup(dataFolder, join(team.root, "web")),
    /new or empty folder/,
  );
});

test("a restored server refuses a workspace whose folder is missing, and still makes new ones", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n\nKeep me.\n" });
  const copy = join(team.root, "copy");
  await requestBackup(join(team.root, "data"), copy);
  await rm(join(copy, "workspaces", team.workspaceId), { recursive: true });
  const restored = await serveTeam({
    dataFolder: copy,
    webAppFolder: join(team.root, "web"),
    host: "127.0.0.1",
    port: 0,
  });
  try {
    await assert.rejects(
      restored.workspace(team.workspaceId),
      new RegExp(`${team.workspaceId}.*missing`),
    );
    const owner = restored.store.workspaces.members(team.workspaceId)[0];
    assert.ok(owner !== undefined);
    const created = restored.store.workspaces.create("New", owner.userId);
    const host = await restored.workspace(created.id);
    assert.equal(host.folder, join(copy, "workspaces", created.id));
  } finally {
    await restored.close();
  }
});
