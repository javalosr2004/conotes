import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mentionMarkdown } from "@conotes/core";
import type { MentionTarget } from "@conotes/core";
import type { ServerToRuntimeMessage } from "@conotes/protocol";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { FakeRuntime, fakeRuntimeStatus } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";

type TurnStart = Extract<ServerToRuntimeMessage, { type: "turn.start" }>;

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };
const agents = ["fake", "other", "third", "fourth", "fifth"];

function agent(id: string): MentionTarget {
  return { kind: "agent", id };
}

async function open(): Promise<{
  host: WorkspaceHost;
  ana: TestClient;
  runtime: FakeRuntime;
  pageId: string;
}> {
  const folder = await makeWorkspace({ "Plan.md": "Plan for the week\n" });
  const host = await WorkspaceHost.open(folder, {
    ...never,
    people: () => [{ userId: "ana", name: "Ana" }],
  });
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  await ana.joined;
  const base = fakeRuntimeStatus.agents[0];
  if (base === undefined) throw new Error("No fake agent");
  const runtime = await FakeRuntime.attach(
    host,
    { userId: "ana", name: "Ana" },
    "ana-computer",
    {
      ...fakeRuntimeStatus,
      maxTurns: 8,
      agents: agents.map((id) => ({ ...base, id, name: id })),
    },
  );
  return { host, ana, runtime, pageId: pageIdAt(host, "Plan.md") };
}

function starts(runtime: FakeRuntime): TurnStart[] {
  return runtime.sent.filter(
    (message): message is TurnStart => message.type === "turn.start",
  );
}

async function agentReplies(
  runtime: FakeRuntime,
  start: TurnStart,
  body: string,
): Promise<void> {
  const input = start.input;
  if (input.kind !== "comment") throw new Error("Not a comment turn");
  await runtime.receive({
    v: 1,
    type: "tool.call",
    chatId: start.chatId,
    turnId: start.turnId,
    requestId: randomUUID(),
    name: "comment",
    input: { action: "reply", threadId: input.threadId, body },
  });
}

async function commentOn(
  ana: TestClient,
  pageId: string,
  body: string,
): Promise<string> {
  const threadId = randomUUID();
  if (ana.pageId !== pageId) await ana.open(pageId);
  await ana.request({
    v: 1,
    type: "comment.create",
    pageId,
    threadId,
    commentId: randomUUID(),
    anchor: { quote: "Plan", before: "", after: "" },
    body,
    toAgent: null,
  });
  return threadId;
}

test("mentioning an agent in a comment starts its turn and its reply lands in the thread", async () => {
  const { host, ana, runtime, pageId } = await open();
  const threadId = await commentOn(
    ana,
    pageId,
    `${mentionMarkdown("other", agent("other"))} tighten this`,
  );
  const start = await runtime.waitFor("turn.start");
  assert.equal(start.agent.agent, "other");
  assert.equal(start.startedBy.userId, "ana");
  assert.equal(start.input.kind, "comment");
  assert.equal(start.input.threadId, threadId);
  await agentReplies(runtime, start, "Tightened.");
  const thread = await eventually(() =>
    ana
      .of("thread.changed")
      .find((message) => message.thread.comments.length === 2),
  );
  assert.equal(thread.thread.comments[1]?.author.kind, "agent");
  assert.equal(thread.thread.comments[1].body, "Tightened.");
  await host.close();
});

test("agents hand work to each other until the hop limit, then leave a note", async () => {
  const { host, ana, runtime, pageId } = await open();
  await commentOn(ana, pageId, `${mentionMarkdown("fake", agent("fake"))} go`);
  let start = await runtime.waitFor("turn.start");
  for (const next of ["other", "third", "fourth"]) {
    await agentReplies(
      runtime,
      start,
      `Passing to ${mentionMarkdown(next, agent(next))}`,
    );
    start = await runtime.waitFor(
      "turn.start",
      (message) => message.agent.agent === next,
    );
  }
  assert.equal(starts(runtime).length, 4);
  await agentReplies(
    runtime,
    start,
    `Passing to ${mentionMarkdown("fifth", agent("fifth"))}`,
  );
  const note = await eventually(() =>
    ana
      .of("thread.changed")
      .flatMap((message) => message.thread.comments)
      .find((comment) => comment.body.includes("did not hand this")),
  );
  assert.equal(note.author.kind === "agent" && note.author.agent, "fourth");
  assert.equal(starts(runtime).length, 4);
  await host.close();
});

test("an agent mentioning itself starts nothing", async () => {
  const { host, ana, runtime, pageId } = await open();
  await commentOn(ana, pageId, `${mentionMarkdown("fake", agent("fake"))} go`);
  const start = await runtime.waitFor("turn.start");
  await agentReplies(
    runtime,
    start,
    `Note to ${mentionMarkdown("fake", agent("fake"))}`,
  );
  await eventually(() =>
    ana
      .of("thread.changed")
      .some((message) => message.thread.comments.length === 2),
  );
  await host.idle();
  assert.equal(starts(runtime).length, 1);
  await host.close();
});

test("an agent mentioned in page text starts a turn on that page", async () => {
  const { host, ana, runtime, pageId } = await open();
  await ana.open(pageId);
  await ana.request({
    v: 1,
    type: "page.steps",
    pageId,
    version: 0,
    clientId: "ana-tab",
    steps: [
      {
        stepType: "replace",
        from: 1,
        to: 1,
        slice: {
          content: [
            {
              type: "text",
              text: "@other ",
              marks: [
                {
                  type: "link",
                  attrs: { href: "mention:agent/other", title: null },
                },
              ],
            },
          ],
        },
      },
    ],
  });
  const start = await runtime.waitFor("turn.start");
  assert.equal(start.agent.agent, "other");
  assert.equal(start.input.kind, "message");
  assert.equal(start.input.page?.pageId, pageId);
  assert.match(start.input.text, /Ana mentioned you/);
  await host.close();
});
