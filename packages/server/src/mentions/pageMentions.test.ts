import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionMarkdown, mentionsInDoc } from "@conotes/core";
import { TestClient } from "../testing/testClient";
import {
  agent,
  attachRuntime,
  commentOn,
  edit,
  mentionAt,
  openMentions,
  placeMention,
  sendMention,
  settle,
  starts,
} from "../testing/mentionHost";
import type { TurnStart } from "../testing/mentionHost";
import type { FakeRuntime } from "../testing/fakeRuntime";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";

function ended(runtime: FakeRuntime, start: TurnStart): Promise<void> {
  return runtime.receive({
    v: 1,
    type: "turn.ended",
    chatId: start.chatId,
    turnId: start.turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });
}

function mentionIds(client: TestClient): (string | null)[] {
  return mentionsInDoc(client.editor().doc).map((mention) => mention.id);
}

test("every new page mention of an agent starts it, from one person or two", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  const boRuntime = await attachRuntime(host, "bo");
  const bo = new TestClient(host, "bo-tab", "Bo", "bo");
  await bo.joined;
  await ana.open(pageId);
  await mentionAt(ana, "other");
  const first = await runtime.waitFor("turn.start");
  await mentionAt(ana, "other");
  await ended(runtime, first);
  await eventually(() => starts(runtime).length === 2);
  await bo.open(pageId);
  await mentionAt(bo, "other");
  const fromBo = await boRuntime.waitFor("turn.start");
  assert.equal(fromBo.startedBy.userId, "bo");
  await settle(host);
  assert.equal(starts(runtime).length, 2);
  await host.close();
});

test("a mention restored by undo or redo, or split by Enter, starts nothing again", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  await ana.open(pageId);
  await mentionAt(ana, "other", 1, "m1");
  await runtime.waitFor("turn.start");
  for (let round = 0; round < 2; round += 1) {
    await edit(ana, (state) => state.tr.delete(1, 8));
    await placeMention(ana, "other", 1, "m1");
  }
  await edit(ana, (state) => state.tr.split(4));
  assert.deepEqual(mentionIds(ana), ["m1", "m1"]);
  await settle(host);
  assert.equal(starts(runtime).length, 1);
  await host.close();
});

test("an undo after a restart starts nothing again", async () => {
  const opened = await openMentions();
  await opened.ana.open(opened.pageId);
  await mentionAt(opened.ana, "other", 1, "m1");
  await opened.runtime.waitFor("turn.start");
  await edit(opened.ana, (state) => state.tr.delete(1, 8));
  await opened.host.close();
  const { host, ana, runtime, pageId } = await openMentions(10, opened.folder);
  await ana.open(pageId);
  await placeMention(ana, "other", 1, "m1");
  await mentionAt(ana, "third", 1, "m2");
  await runtime.waitFor("turn.start");
  await settle(host);
  assert.deepEqual(
    starts(runtime).map((start) => start.agent.agent),
    ["third"],
  );
  await host.close();
});

test("a mention already on a page when it loads never starts, even with no record of it", async () => {
  const folder = await makeWorkspace({
    "Plan.md": "[@other](mention:agent/other#m1) Plan for the week\n",
  });
  const { host, ana, runtime, pageId } = await openMentions(10, folder);
  await ana.open(pageId);
  await edit(ana, (state) => state.tr.delete(1, 7));
  await placeMention(ana, "other", 1, "m1");
  await mentionAt(ana, "third", 1, "m2");
  await runtime.waitFor("turn.start");
  await settle(host);
  assert.deepEqual(
    starts(runtime).map((start) => start.agent.agent),
    ["third"],
  );
  await host.close();
});

test("an agent writing the page keeps its mentions and starts only new ones", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  await ana.open(pageId);
  await mentionAt(ana, "other", 1, "m1");
  const start = await runtime.waitFor("turn.start");
  const other = mentionMarkdown("other", agent("other"));
  let before = "[@other](mention:agent/other#m1) Plan for the week\n";
  const write = async (content: string, editId: string): Promise<void> => {
    await runtime.receive({
      v: 1,
      type: "file.changed",
      path: "Plan.md",
      baseVersion: null,
      content,
      before,
      by: { chatId: start.chatId, turnId: start.turnId, editId },
    });
    before = content;
  };
  await write(
    `${other} Plan for the week\n\nAll of the whole week\n`,
    "rewrite",
  );
  await eventually(() => ana.text().includes("whole week"));
  assert.deepEqual(mentionIds(ana), ["m1"]);
  const third = mentionMarkdown("third", agent("third"));
  await write(
    `${other} Plan for the week\n\nAll of the whole week\n\nAsk ${third}\n`,
    "add",
  );
  const handed = await runtime.waitFor(
    "turn.start",
    (message) => message.agent.agent === "third",
  );
  assert.equal(handed.startedBy.userId, "ana");
  const ids = await eventually(() => {
    const found = mentionIds(ana);
    return found.length === 2 ? found : null;
  });
  assert.equal(ids[0], "m1");
  assert.match(ids[1] ?? "", /^[a-f0-9]{12}$/);
  await settle(host);
  assert.equal(starts(runtime).length, 2);
  await host.close();
});

test("a person's mentions are never limited", async () => {
  const { host, ana, pageId } = await openMentions();
  for (let count = 0; count < 12; count += 1) {
    await commentOn(
      ana,
      pageId,
      `${mentionMarkdown("other", agent("other"))} item ${String(count)}`,
    );
  }
  await settle(host);
  const chats = new Set(
    ana.of("chat.changed").map((message) => message.chat.id),
  );
  assert.equal(chats.size, 12);
  await host.close();
});

test("a page mention waits for its send, then the agent gets the whole request", async () => {
  const { host, ana, runtime, pageId } = await openMentions();
  await ana.open(pageId);
  await placeMention(ana, "other", 1, "m1");
  ana.type(" tidy this table", (doc) => doc.child(0).nodeSize - 1);
  await ana.pushUntilConfirmed();
  await settle(host);
  assert.equal(starts(runtime).length, 0);
  await sendMention(ana, "m1");
  const start = await runtime.waitFor("turn.start");
  if (start.input.kind !== "comment") throw new Error("Not a comment turn");
  const first = start.input.comments[0];
  assert.match(first?.body ?? "", /^\[@other\]\(mention:agent\/other\) Plan/);
  assert.match(first?.body ?? "", /tidy this table$/);
  await host.close();
});

test("a send for an unknown, foreign, old or already sent mention is refused", async () => {
  const folder = await makeWorkspace({
    "Plan.md": "[@other](mention:agent/other#old) Plan for the week\n",
  });
  const { host, ana, runtime, pageId } = await openMentions(10, folder);
  const bo = new TestClient(host, "bo-tab", "Bo", "bo");
  await bo.joined;
  await bo.open(pageId);
  await ana.open(pageId);
  await placeMention(ana, "third", 1, "m1");
  const refused = /not waiting/;
  await assert.rejects(sendMention(ana, "nope"), refused);
  await assert.rejects(sendMention(ana, "old"), refused);
  await assert.rejects(sendMention(bo, "m1"), refused);
  await sendMention(ana, "m1");
  await runtime.waitFor("turn.start");
  await assert.rejects(sendMention(ana, "m1"), refused);
  await settle(host);
  assert.equal(starts(runtime).length, 1);
  await host.close();
});
