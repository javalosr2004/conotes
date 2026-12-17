import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { mentionMarkdown, ownerAccess, schema } from "@conotes/core";
import type { Access } from "@conotes/core";
import { inboxFileSchema } from "@conotes/protocol";
import type { ServerMessage } from "@conotes/protocol";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";

type Listed = Extract<ServerMessage, { type: "inbox.changed" }>;

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };
const people = [
  { userId: "ana", name: "Ana" },
  { userId: "bo", name: "Bo" },
];
const anchor = { quote: "Plan", before: "", after: "" };

async function open(
  accessOf: (userId: string) => Access = () => ownerAccess,
  opened: { host: WorkspaceHost | null } = { host: null },
): Promise<{ host: WorkspaceHost; ana: TestClient; bo: TestClient }> {
  const folder = await makeWorkspace({
    "Plan.md": "Plan for the week\n",
    "Secret.md": "Secret plan\n",
  });
  const host = await WorkspaceHost.open(folder, {
    ...never,
    people: () => people,
    accessOf,
  });
  opened.host = host;
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  const bo = new TestClient(host, "bo-tab", "Bo", "bo");
  await ana.joined;
  await bo.joined;
  return { host, ana, bo };
}

function inbox(client: TestClient): Listed {
  const listed = client.last("inbox.changed");
  if (listed === undefined) throw new Error("No inbox yet");
  return listed;
}

function comment(pageId: string, body: string, threadId = randomUUID()) {
  return {
    v: 1 as const,
    type: "comment.create" as const,
    pageId,
    threadId,
    commentId: randomUUID(),
    anchor,
    body,
    toAgent: null,
  };
}

test("a mention in a comment reaches the person's inbox until they look", async () => {
  const { host, ana, bo } = await open();
  const pageId = pageIdAt(host, "Plan.md");
  const bob = mentionMarkdown("Bo", { kind: "person", id: "bo" });
  await ana.request(comment(pageId, `Can you check this ${bob}?`));
  const listed = await eventually(() =>
    inbox(bo).items.some((entry) => entry.unread) ? inbox(bo) : null,
  );
  const [first] = listed.items;
  assert.equal(first?.item.kind, "mention");
  assert.equal(first.item.by, "Ana");
  assert.match(first.item.text, /check this @Bo/);
  assert.deepEqual(listed.pages, [pageId]);
  assert.deepEqual(inbox(ana).pages, []);
  await bo.request({
    v: 1,
    type: "seen.mark",
    target: { kind: "page", pageId },
  });
  await eventually(() => inbox(bo).pages.length === 0);
  assert.equal(inbox(bo).items[0]?.unread, false);
  await host.close();
});

test("a reply in a thread tells the people already in it", async () => {
  const { host, ana, bo } = await open();
  const pageId = pageIdAt(host, "Plan.md");
  const first = comment(pageId, "First thought");
  await ana.request(first);
  await bo.request({
    v: 1,
    type: "comment.reply",
    pageId,
    threadId: first.threadId,
    commentId: randomUUID(),
    body: "Agreed",
    toAgent: null,
  });
  const reply = await eventually(() =>
    inbox(ana).items.find((entry) => entry.item.kind === "reply"),
  );
  assert.equal(reply.unread, true);
  assert.equal(reply.item.kind === "reply" && reply.item.by, "Bo");
  await host.close();
});

test("no inbox item or dot reveals a page the person cannot open", async () => {
  const opened: { host: WorkspaceHost | null } = { host: null };
  const { host, ana, bo } = await open((userId) => {
    if (userId !== "bo") return ownerAccess;
    const pageId =
      opened.host === null ? null : pageIdAt(opened.host, "Plan.md");
    return {
      role: null,
      pages: pageId === null ? [] : [{ pageId, role: "viewer" }],
    };
  }, opened);
  const plan = pageIdAt(host, "Plan.md");
  const secret = pageIdAt(host, "Secret.md");
  const bob = mentionMarkdown("Bo", { kind: "person", id: "bo" });
  await ana.request(comment(secret, `Secret for ${bob}`));
  await ana.request(comment(plan, `Open for ${bob}`));
  await eventually(() => inbox(bo).items.length === 1);
  await host.idle();
  const listed = inbox(bo);
  assert.equal(listed.items.length, 1);
  assert.deepEqual(
    listed.items.map((entry) =>
      entry.item.kind === "mention" ? entry.item.pageId : null,
    ),
    [plan],
  );
  assert.deepEqual(listed.pages, [plan]);
  assert.ok(!JSON.stringify(bo.of("inbox.changed")).includes(secret));
  await host.close();
});

test("a waiting question shows first, and a finished turn leaves its chat unread", async () => {
  const { host, ana } = await open();
  const runtime = await FakeRuntime.attach(host, {
    userId: "ana",
    name: "Ana",
  });
  const chatId = randomUUID();
  const turnId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await runtime.waitFor("turn.start");
  const address = { v: 1 as const, chatId, turnId };
  await runtime.receive({
    ...address,
    type: "turn.event",
    event: { type: "question.asked", questionId: "q1", text: "Which plan?" },
  });
  const asking = await eventually(() =>
    inbox(ana).items.find((entry) => entry.item.kind === "asking"),
  );
  assert.equal(
    asking.item.kind === "asking" && asking.item.text,
    "Which plan?",
  );
  await runtime.receive({
    ...address,
    type: "turn.ended",
    result: { kind: "finished", stopReason: "end_turn" },
  });
  await eventually(() =>
    inbox(ana).chats.includes(chatId) &&
    !inbox(ana).items.some((entry) => entry.item.kind === "asking")
      ? true
      : null,
  );
  await ana.request({
    v: 1,
    type: "seen.mark",
    target: { kind: "chat", chatId },
  });
  await eventually(() => inbox(ana).chats.length === 0);
  await host.close();
});

test("someone else's chat cannot be marked seen", async () => {
  const { host, ana, bo } = await open();
  const runtime = await FakeRuntime.attach(host, {
    userId: "ana",
    name: "Ana",
  });
  const chatId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  await assert.rejects(
    bo.request({ v: 1, type: "seen.mark", target: { kind: "chat", chatId } }),
    /owner/,
  );
  await host.close();
});

test("a mention typed into a page tells the person mentioned", async () => {
  const { host, ana, bo } = await open();
  const pageId = pageIdAt(host, "Plan.md");
  await ana.open(pageId);
  const state = ana.editor();
  const href = "mention:person/bo";
  const link = schema.marks.link.create({ href });
  ana.state = state.apply(
    state.tr.insert(state.doc.content.size - 1, schema.text(" @Bo", [link])),
  );
  await ana.pushUntilConfirmed();
  const mention = await eventually(() =>
    inbox(bo).items.find((entry) => entry.item.kind === "mention"),
  );
  assert.equal(mention.item.kind === "mention" && mention.item.threadId, null);
  assert.equal(mention.item.kind === "mention" && mention.item.by, "Ana");
  await ana.pushUntilConfirmed();
  await host.idle();
  assert.equal(inbox(bo).items.length, 1);
  for (let round = 0; round < 2; round += 1) {
    const typed = ana.editor();
    const end = typed.doc.content.size - 1;
    ana.state = typed.apply(typed.tr.delete(end - 4, end));
    await ana.pushUntilConfirmed();
    const removed = ana.editor();
    ana.state = removed.apply(
      removed.tr.insert(
        removed.doc.content.size - 1,
        schema.text(" @Bo", [link]),
      ),
    );
    await ana.pushUntilConfirmed();
  }
  await host.idle();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(inbox(bo).items.length, 1);
  await host.close();
});

test("someone who joins later is offered to those already here", async () => {
  const members = [{ userId: "ana", name: "Ana" }];
  const folder = await makeWorkspace({ "Plan.md": "Plan\n" });
  const host = await WorkspaceHost.open(folder, {
    ...never,
    people: () => members,
  });
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  await ana.joined;
  assert.deepEqual(ana.last("people.listed")?.people, members);
  members.push({ userId: "cy", name: "Cy" });
  const cy = new TestClient(host, "cy-tab", "Cy", "cy");
  await cy.joined;
  const listed = await eventually(() =>
    ana.last("people.listed")?.people.length === 2
      ? ana.last("people.listed")
      : null,
  );
  assert.deepEqual(
    listed.people.map((person) => person.name),
    ["Ana", "Cy"],
  );
  await host.close();
});

test("a page guest is told only about themselves, members about everyone", async () => {
  const opened: { host: WorkspaceHost | null } = { host: null };
  const { host, ana, bo } = await open((userId) => {
    if (userId !== "bo") return ownerAccess;
    const pageId =
      opened.host === null ? null : pageIdAt(opened.host, "Plan.md");
    return {
      role: null,
      pages: pageId === null ? [] : [{ pageId, role: "viewer" }],
    };
  }, opened);
  assert.deepEqual(ana.last("people.listed")?.people, people);
  assert.deepEqual(bo.last("people.listed")?.people, [
    { userId: "bo", name: "Bo" },
  ]);
  await host.close();
});

async function inboxOnDisk(folder: string): Promise<unknown> {
  const names = await readdir(join(folder, ".conotes", "inbox"));
  const [name] = names;
  if (name === undefined) return null;
  return JSON.parse(
    await readFile(join(folder, ".conotes", "inbox", name), "utf8"),
  );
}

test("the time someone first came is kept across a restart", async () => {
  const folder = await makeWorkspace({ "Plan.md": "Plan\n" });
  const first = await WorkspaceHost.open(folder, {
    ...never,
    people: () => people,
  });
  const ana = new TestClient(first, "ana-tab", "Ana", "ana");
  await ana.joined;
  await first.close();
  const before = await inboxOnDisk(folder);
  assert.ok(before !== null);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await WorkspaceHost.open(folder, {
    ...never,
    people: () => people,
  });
  const again = new TestClient(second, "ana-tab-2", "Ana", "ana");
  await again.joined;
  await second.close();
  assert.deepEqual(await inboxOnDisk(folder), before);
});

test("marking a page seen says the same about a page someone cannot open as about none", async () => {
  const opened: { host: WorkspaceHost | null } = { host: null };
  const { host, bo } = await open((userId) => {
    if (userId !== "bo") return ownerAccess;
    const pageId =
      opened.host === null ? null : pageIdAt(opened.host, "Plan.md");
    return {
      role: null,
      pages: pageId === null ? [] : [{ pageId, role: "viewer" }],
    };
  }, opened);
  const refusal = async (pageId: string): Promise<unknown> => {
    try {
      await bo.request({
        v: 1,
        type: "seen.mark",
        target: { kind: "page", pageId },
      });
    } catch (error) {
      return error instanceof Error ? error.message : error;
    }
    return null;
  };
  const hidden = await refusal(pageIdAt(host, "Secret.md"));
  assert.notEqual(hidden, null);
  assert.equal(hidden, await refusal(randomUUID()));
  assert.equal(await refusal(pageIdAt(host, "Plan.md")), null);
  await host.close();
});

test("seen marks only pages that exist and forget pages that are gone", async () => {
  const folder = await makeWorkspace({
    "Plan.md": "Plan\n",
    "Old.md": "Old\n",
  });
  const host = await WorkspaceHost.open(folder, {
    ...never,
    people: () => people,
  });
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  await ana.joined;
  await assert.rejects(
    ana.request({
      v: 1,
      type: "seen.mark",
      target: { kind: "page", pageId: randomUUID() },
    }),
  );
  const old = pageIdAt(host, "Old.md");
  const plan = pageIdAt(host, "Plan.md");
  await ana.request({
    v: 1,
    type: "seen.mark",
    target: { kind: "page", pageId: old },
  });
  await ana.request({ v: 1, type: "page.trash", path: "Old.md" });
  await ana.request({
    v: 1,
    type: "seen.mark",
    target: { kind: "page", pageId: plan },
  });
  await host.close();
  const file = inboxFileSchema.parse(await inboxOnDisk(folder));
  assert.deepEqual(Object.keys(file.seen), [`page:${plan}`]);
});

test("a comment is kept when telling people about it fails", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const folder = await makeWorkspace({ "Plan.md": "Plan for the week\n" });
  await mkdir(join(folder, ".conotes"), { recursive: true });
  await writeFile(join(folder, ".conotes", "inbox"), "not a folder");
  const host = await WorkspaceHost.open(folder, {
    ...never,
    people: () => people,
  });
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  await ana.joined;
  const pageId = pageIdAt(host, "Plan.md");
  await ana.open(pageId);
  const bob = mentionMarkdown("Bo", { kind: "person", id: "bo" });
  await ana.request(comment(pageId, `Look ${bob}`));
  assert.equal(ana.last("thread.changed")?.thread.comments.length, 1);
  await host.close();
});
