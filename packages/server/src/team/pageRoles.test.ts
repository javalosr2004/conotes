import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { sessionSchema } from "@conotes/protocol";
import type { PageRole } from "@conotes/protocol";
import { FakeRuntime } from "../testing/fakeRuntime";
import type { Tab } from "../testing/socketTab";
import { pageIdAt } from "../testing/testClient";
import { eventually } from "../testing/workspaceFolder";
import {
  joinedTab,
  member,
  refusal,
  signUpOwner,
  startTestTeam,
  teamspace,
} from "../testing/testTeam";
import type { TestTeam } from "../testing/testTeam";
import type { WorkspaceHost } from "../workspace/workspaceHost";

const files = {
  "Welcome.md": "Hello.\n",
  "Roadmap.md": "Ship it.\n",
  "Team.md": "Team.\n",
  "Team/Payroll.md": "Locked page.\n",
};

interface Person {
  cookie: string;
  userId: string;
}

async function teamWithCy(): Promise<{
  team: TestTeam;
  host: WorkspaceHost;
  workspaceId: string;
  ana: Tab;
  anaId: string;
  cy: Person;
  grant: (person: Person, path: string, role: PageRole) => Promise<void>;
}> {
  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  const workspaceId = await teamspace(team, cookie, files);
  const ana = await joinedTab(team, cookie, workspaceId, "ana");
  const host = await team.server.workspace(workspaceId);
  const session = sessionSchema.parse(
    (await team.call("/api/session", undefined, cookie)).body,
  );
  if (session.kind !== "user") throw new Error("The owner is not signed in");
  const cy = await member(team, ana, "editor", {
    name: "Cy",
    email: "cy@example.com",
  });
  const grant = async (
    person: Person,
    path: string,
    role: PageRole,
  ): Promise<void> => {
    const pageId = pageIdAt(host, path);
    ana.send({ v: 1, type: "grant.set", pageId, userId: person.userId, role });
    await eventually(
      () => host.access.roleOn(person.userId, pageId) === role || null,
    );
  };
  return {
    team,
    host,
    workspaceId,
    ana,
    anaId: session.user.id,
    cy,
    grant,
  };
}

async function startTurn(
  host: WorkspaceHost,
  tab: Tab,
  userId: string,
): Promise<{ runtime: FakeRuntime; chatId: string; turnId: string }> {
  const runtime = await FakeRuntime.attach(
    host,
    { userId, name: "Someone" },
    `mac-${randomUUID()}`,
  );
  const chatId = randomUUID();
  const turnId = randomUUID();
  tab.send({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  tab.send({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await runtime.waitFor("turn.start");
  return { runtime, chatId, turnId };
}

async function agentWrote(
  host: WorkspaceHost,
  tab: Tab,
  userId: string,
  path: string,
  written: string,
): Promise<{ chatId: string; turnId: string }> {
  const before = await readFile(join(host.folder, path), "utf8");
  const { runtime, chatId, turnId } = await startTurn(host, tab, userId);
  await writeFile(join(host.folder, path), written);
  await runtime.receive({
    v: 1,
    type: "file.changed",
    path,
    baseVersion: null,
    content: written,
    before,
    by: { chatId, turnId, editId: "e1" },
  });
  assert.equal((await runtime.waitFor("file.result")).result.kind, "applied");
  await runtime.receive({
    v: 1,
    type: "turn.ended",
    chatId,
    turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });
  await tab.next("chat.changed");
  return { chatId, turnId };
}

async function settle(): Promise<void> {
  await new Promise((done) => setTimeout(done, 300));
}

test("a viewer raised to commenter on one page can comment there", async () => {
  const { team, host, workspaceId, ana } = await teamWithCy();
  const ben = await member(team, ana, "viewer", {
    name: "Ben",
    email: "ben@example.com",
  });
  const benTab = await joinedTab(team, ben.cookie, workspaceId, "ben");
  const roadmap = pageIdAt(host, "Roadmap.md");
  benTab.send({ v: 1, type: "page.subscribe", pageId: roadmap });
  await benTab.next("page.snapshot");
  const comment = {
    v: 1,
    type: "comment.create",
    pageId: roadmap,
    threadId: randomUUID(),
    commentId: randomUUID(),
    anchor: { quote: "Ship", before: "", after: " it." },
    body: "Looks good",
    toAgent: null,
  } as const;
  assert.equal(await refusal(benTab, comment), "forbidden");
  ana.send({
    v: 1,
    type: "grant.set",
    pageId: roadmap,
    userId: ben.userId,
    role: "commenter",
  });
  await eventually(
    () => host.access.roleOn(ben.userId, roadmap) === "commenter" || null,
  );
  benTab.send({ ...comment, threadId: randomUUID() });
  const changed = await benTab.next("thread.changed");
  benTab.send({
    v: 1,
    type: "thread.resolve",
    pageId: roadmap,
    threadId: changed.thread.id,
    resolved: true,
  });
  assert.equal((await benTab.next("thread.changed")).thread.resolved, true);
});

test("an agent comments only where the person who started it may comment", async () => {
  const { team, host, workspaceId, cy, grant } = await teamWithCy();
  const cyTab = await joinedTab(team, cy.cookie, workspaceId, "cy");
  const { runtime, chatId, turnId } = await startTurn(host, cyTab, cy.userId);
  const act = async (
    requestId: string,
    input: Record<string, string>,
  ): Promise<{ kind: string; threadId?: string }> => {
    await runtime.receive({
      v: 1,
      type: "tool.call",
      chatId,
      turnId,
      requestId,
      name: "comment",
      input,
    });
    const acted = await runtime.waitFor(
      "tool.result",
      (message) => message.requestId === requestId,
    );
    const threadId = /The thread is ([\w-]+)\./.exec(acted.text)?.[1];
    return acted.isError
      ? { kind: "refused" }
      : { kind: "done", ...(threadId === undefined ? {} : { threadId }) };
  };
  const opened = await act("open", {
    action: "open",
    path: "Roadmap.md",
    find: "Ship it",
    body: "Opened while Cy may edit",
  });
  assert.equal(opened.kind, "done");
  const threadId = opened.threadId ?? "";
  await grant(cy, "Roadmap.md", "viewer");
  for (const [requestId, action] of [
    [
      "open-again",
      { action: "open", path: "Roadmap.md", find: "Ship it", body: "x" },
    ],
    ["reply", { action: "reply", threadId, body: "x" }],
    ["resolve", { action: "resolve", threadId }],
  ] as const) {
    assert.equal((await act(requestId, action)).kind, "refused", requestId);
  }
  const welcome = await act("welcome", {
    action: "open",
    path: "Welcome.md",
    find: "Hello",
    body: "Cy may still comment here",
  });
  assert.equal(welcome.kind, "done");
});

test("trashing or moving a page needs edit on every page under it", async () => {
  const { team, host, workspaceId, cy, grant } = await teamWithCy();
  await grant(cy, "Team/Payroll.md", "viewer");
  const cyTab = await joinedTab(team, cy.cookie, workspaceId, "cy");
  for (const message of [
    { v: 1, type: "page.trash", path: "Team/Payroll.md" },
    { v: 1, type: "page.trash", path: "Team.md" },
    {
      v: 1,
      type: "page.move",
      path: "Team.md",
      parent: "Roadmap.md",
      index: 0,
    },
  ] as const) {
    assert.equal(await refusal(cyTab, message), "forbidden", message.type);
  }
  await settle();
  await access(join(host.folder, "Team/Payroll.md"));
  cyTab.send({ v: 1, type: "page.trash", path: "Welcome.md" });
  await eventually(() =>
    access(join(host.folder, "Welcome.md")).then(
      () => null,
      () => true,
    ),
  );
});

test("undo needs edit, at undo time, on every page it writes, even for the chat's owner", async () => {
  const { team, host, workspaceId, ana, anaId, cy, grant } = await teamWithCy();
  const written = "Ship it, says Ana's agent.\n";
  const anas = await agentWrote(host, ana, anaId, "Roadmap.md", written);
  await grant(cy, "Roadmap.md", "viewer");
  const cyTab = await joinedTab(team, cy.cookie, workspaceId, "cy");
  const undo = (turn: { chatId: string; turnId: string }) =>
    ({
      v: 1,
      type: "chat.undo",
      chatId: turn.chatId,
      turnId: turn.turnId,
      editId: null,
    }) as const;
  assert.equal(await refusal(cyTab, undo(anas)), "forbidden");
  const cys = await agentWrote(
    host,
    cyTab,
    cy.userId,
    "Welcome.md",
    "Hello from Cy's agent.\n",
  );
  await grant(cy, "Welcome.md", "viewer");
  assert.equal(await refusal(cyTab, undo(cys)), "forbidden");
  await settle();
  const text = (path: string) => readFile(join(host.folder, path), "utf8");
  assert.ok((await text("Roadmap.md")).endsWith(written));
  assert.ok((await text("Welcome.md")).endsWith("Hello from Cy's agent.\n"));
  await grant(cy, "Welcome.md", "editor");
  cyTab.send(undo(cys));
  await eventually(
    async () => (await text("Welcome.md")).endsWith("\nHello.\n") || null,
  );
});
