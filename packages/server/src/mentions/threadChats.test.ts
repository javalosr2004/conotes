import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mentionMarkdown } from "@conotes/core";
import { TestClient } from "../testing/testClient";
import {
  agent,
  agentReplies,
  attachRuntime,
  commentOn,
  edit,
  mentionAt,
  openMentions,
  settle,
  starts,
  threadOf,
} from "../testing/mentionHost";
import type { TurnStart } from "../testing/mentionHost";
import type { FakeRuntime } from "../testing/fakeRuntime";
import { eventually } from "../testing/workspaceFolder";

const other = mentionMarkdown("other", agent("other"));

function ended(runtime: FakeRuntime, start: TurnStart): Promise<void> {
  return runtime.receive({
    v: 1,
    type: "turn.ended",
    chatId: start.chatId,
    turnId: start.turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });
}

test("a second mention in a thread queues behind the first and continues its chat", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  const threadId = await commentOn(ana, pageId, `${other} draft it`);
  const first = await runtime.waitFor("turn.start");
  assert.equal(threadOf(first), threadId);
  await commentOn(ana, pageId, `${other} and shorten it`, threadId);
  await settle(host);
  assert.equal(starts(runtime).length, 1);
  await ended(runtime, first);
  const second = await runtime.waitFor(
    "turn.start",
    (message) => message.turnId !== first.turnId,
  );
  assert.equal(second.chatId, first.chatId);
  assert.equal(threadOf(second), threadId);
  const summary = ana.last("chat.changed");
  assert.deepEqual(summary?.chat.thread, { pageId, threadId });
  await host.close();
});

test("two people mentioning an agent in one thread get a chat each", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  const boRuntime = await attachRuntime(host, "bo");
  const bo = new TestClient(host, "bo-tab", "Bo", "bo");
  await bo.joined;
  const threadId = await commentOn(ana, pageId, `${other} draft it`);
  const fromAna = await runtime.waitFor("turn.start");
  await commentOn(bo, pageId, `${other} and for me`, threadId);
  const fromBo = await boRuntime.waitFor("turn.start");
  assert.notEqual(fromBo.chatId, fromAna.chatId);
  assert.equal(fromBo.startedBy.userId, "bo");
  assert.equal(threadOf(fromBo), threadId);
  await host.close();
});

test("a page mention opens a thread on the mention, and the agent answers there", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  await ana.open(pageId);
  await mentionAt(ana, "other");
  const start = await runtime.waitFor("turn.start");
  const threadId = threadOf(start);
  const opened = await eventually(() =>
    ana.of("thread.changed").find((message) => message.thread.id === threadId),
  );
  assert.equal(opened.thread.anchor.quote, "@other");
  assert.equal(opened.thread.comments[0]?.author.kind, "person");
  await agentReplies(runtime, start, "Done on the page.");
  await eventually(() =>
    ana
      .of("thread.changed")
      .some(
        (message) =>
          message.thread.id === threadId &&
          message.thread.comments.at(-1)?.body === "Done on the page.",
      ),
  );
  await ended(runtime, start);
  await mentionAt(ana, "other", 3);
  const again = await runtime.waitFor(
    "turn.start",
    (message) => message.turnId !== start.turnId,
  );
  assert.equal(threadOf(again), threadId);
  assert.equal(again.chatId, start.chatId);
  await host.close();
});

test("a page mention inside text that has a thread joins that thread", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  const threadId = await commentOn(ana, pageId, "Is this right?");
  await edit(ana, (state) => state.tr.insertText(" ", 3));
  await mentionAt(ana, "other", 4);
  const start = await runtime.waitFor("turn.start");
  assert.equal(threadOf(start), threadId);
  await settle(host);
  const thread = ana
    .of("thread.changed")
    .filter((message) => message.thread.id === threadId)
    .at(-1);
  assert.equal(thread?.thread.comments.length, 2);
  await host.close();
});

test("a comment for an agent that its thread turns away opens no chat", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  await ana.open(pageId);
  const toAgent = { agent: { runtimeId: "ana-computer", agent: "other" } };
  const threadId = randomUUID();
  const create = {
    v: 1 as const,
    type: "comment.create" as const,
    pageId,
    threadId,
    commentId: randomUUID(),
    anchor: { quote: "Plan", before: "", after: "" },
    body: "Look",
    toAgent: null,
  };
  await ana.request(create);
  await assert.rejects(
    ana.request({ ...create, commentId: randomUUID(), toAgent }),
    /already exists/,
  );
  await assert.rejects(
    ana.request({
      v: 1,
      type: "comment.reply",
      pageId,
      threadId: randomUUID(),
      commentId: randomUUID(),
      body: "Look",
      toAgent,
    }),
    /No such thread/,
  );
  await settle(host);
  assert.deepEqual(ana.of("chat.changed"), []);
  const sent = { ...create, threadId: randomUUID(), commentId: randomUUID() };
  await ana.request({ ...sent, toAgent });
  const start = await runtime.waitFor("turn.start");
  await ana.request({ ...sent, toAgent });
  await settle(host);
  assert.equal(starts(runtime).length, 1);
  assert.equal(
    new Set(ana.of("chat.changed").map((message) => message.chat.id)).size,
    1,
  );
  assert.equal(threadOf(start), sent.threadId);
  await host.close();
});

function says(
  runtime: FakeRuntime,
  start: TurnStart,
  text: string,
): Promise<void> {
  return runtime.receive({
    v: 1,
    type: "turn.event",
    chatId: start.chatId,
    turnId: start.turnId,
    event: { type: "text.delta", delta: text },
  });
}

function bodies(ana: TestClient, threadId: string): string[] {
  const last = ana
    .of("thread.changed")
    .findLast((message) => message.thread.id === threadId);
  return last?.thread.comments.map((comment) => comment.body) ?? [];
}

test("what an agent says last becomes its comment, unless it already commented", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  const threadId = await commentOn(ana, pageId, `${other} is it done?`);
  const first = await runtime.waitFor("turn.start");
  assert.ok(
    runtime.sent.some(
      (message) =>
        message.type === "turn.postsReply" && message.turnId === first.turnId,
    ),
  );
  await says(runtime, first, "It is **done**.");
  await ended(runtime, first);
  await eventually(() => bodies(ana, threadId).length === 2);
  assert.equal(bodies(ana, threadId)[1], "It is **done**.");
  await commentOn(ana, pageId, `${other} and the rest?`, threadId);
  const second = await runtime.waitFor(
    "turn.start",
    (message) => message.turnId !== first.turnId,
  );
  await agentReplies(runtime, second, "The rest too.");
  await says(runtime, second, "I answered in the thread.");
  await ended(runtime, second);
  await settle(host);
  assert.deepEqual(bodies(ana, threadId).slice(2), [
    `${other} and the rest?`,
    "The rest too.",
  ]);
  await host.close();
});

test("a plain reply to an agent's answer stays between people", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  const threadId = await commentOn(ana, pageId, `${other} draft it`);
  const first = await runtime.waitFor("turn.start");
  await says(runtime, first, "Drafted.");
  await ended(runtime, first);
  await eventually(() => bodies(ana, threadId).length === 2);
  await commentOn(ana, pageId, "A note to myself", threadId);
  await settle(host);
  assert.equal(starts(runtime).length, 1);
  await host.close();
});

test("a comment goes on with its writer's own chat, and is answered in the thread", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  const bo = new TestClient(host, "bo-tab", "Bo", "bo");
  await bo.joined;
  await ana.open(pageId);
  const chatId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: "ana-computer", agent: "other" },
  });
  const comment = {
    v: 1 as const,
    type: "comment.create" as const,
    pageId,
    threadId: randomUUID(),
    commentId: randomUUID(),
    anchor: { quote: "Plan", before: "", after: "" },
    body: `${other} shorten this`,
    toAgent: { chatId },
  };
  await assert.rejects(bo.request(comment), /Only the chat's owner/);
  assert.deepEqual(bodies(ana, comment.threadId), []);
  await ana.request(comment);
  const start = await runtime.waitFor("turn.start");
  assert.equal(start.chatId, chatId);
  assert.equal(threadOf(start), comment.threadId);
  await says(runtime, start, "Shortened.");
  await ended(runtime, start);
  await eventually(() => bodies(ana, comment.threadId).length === 2);
  assert.equal(bodies(ana, comment.threadId)[1], "Shortened.");
  await settle(host);
  assert.equal(starts(runtime).length, 1);
  await host.close();
});
