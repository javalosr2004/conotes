import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mentionMarkdown, schema } from "@conotes/core";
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

async function open(agentHandoffs = 10): Promise<{
  host: WorkspaceHost;
  ana: TestClient;
  runtime: FakeRuntime;
  pageId: string;
}> {
  const folder = await makeWorkspace({ "Plan.md": "Plan for the week\n" });
  const host = await WorkspaceHost.open(folder, {
    ...never,
    people: () => [
      { userId: "ana", name: "Ana" },
      { userId: "bo", name: "Bo" },
    ],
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
      agentHandoffs,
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

test("agents hand work along only as often as the computer allows, then leave a note", async () => {
  const { host, ana, runtime, pageId } = await open(2);
  await commentOn(ana, pageId, `${mentionMarkdown("fake", agent("fake"))} go`);
  let start = await runtime.waitFor("turn.start");
  for (const next of ["other", "third"]) {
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
  assert.equal(starts(runtime).length, 3);
  await agentReplies(
    runtime,
    start,
    `Passing to ${mentionMarkdown("fourth", agent("fourth"))}`,
  );
  const note = await eventually(() =>
    ana
      .of("thread.changed")
      .flatMap((message) => message.thread.comments)
      .find((comment) => comment.body.includes("did not hand this")),
  );
  assert.match(note.body, /2 agents in a row/);
  assert.equal(note.author.kind === "agent" && note.author.agent, "third");
  assert.equal(starts(runtime).length, 3);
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

function makeJob(ana: TestClient): Promise<void> {
  return ana.request({
    v: 1,
    type: "job.create",
    jobId: randomUUID(),
    chatId: randomUUID(),
    agent: { runtimeId: "ana-computer", agent: "third" },
    name: "Digest",
    prompt: "Sum up the plan.",
    schedule: null,
  });
}

async function callTool(
  runtime: FakeRuntime,
  start: TurnStart,
  name: string,
  input: Record<string, unknown>,
): Promise<void> {
  await runtime.receive({
    v: 1,
    type: "tool.call",
    chatId: start.chatId,
    turnId: start.turnId,
    requestId: randomUUID(),
    name,
    input,
  });
}

test("a computer that allows no handoffs starts no agent from another agent", async () => {
  const { host, ana, runtime, pageId } = await open(0);
  await commentOn(ana, pageId, `${mentionMarkdown("fake", agent("fake"))} go`);
  const start = await runtime.waitFor("turn.start");
  await agentReplies(
    runtime,
    start,
    `Passing to ${mentionMarkdown("other", agent("other"))}`,
  );
  const note = await eventually(() =>
    ana
      .of("thread.changed")
      .flatMap((message) => message.thread.comments)
      .find((comment) => comment.body.includes("did not hand this")),
  );
  assert.match(note.body, /0 agents in a row/);
  await makeJob(ana);
  await callTool(runtime, start, "run_job", { job: "Digest" });
  const refused = await runtime.waitFor(
    "tool.result",
    (message) => message.isError,
  );
  assert.match(refused.text, /0 agents in a row/);
  assert.equal(starts(runtime).length, 1);
  await host.close();
});

test("a job an agent starts counts as a handoff, and so does what the job hands on", async () => {
  const { host, ana, runtime, pageId } = await open(1);
  await makeJob(ana);
  await commentOn(ana, pageId, `${mentionMarkdown("fake", agent("fake"))} go`);
  const start = await runtime.waitFor("turn.start");
  await callTool(runtime, start, "run_job", { job: "Digest" });
  const job = await runtime.waitFor(
    "turn.start",
    (message) => message.input.kind === "job",
  );
  await callTool(runtime, job, "comment", {
    action: "open",
    path: "Plan.md",
    find: "Plan",
    body: `Over to ${mentionMarkdown("other", agent("other"))}`,
  });
  await eventually(() =>
    ana
      .of("thread.changed")
      .flatMap((message) => message.thread.comments)
      .find((comment) => comment.body.includes("did not hand this")),
  );
  assert.deepEqual(
    starts(runtime).map((message) => message.agent.agent),
    ["fake", "third"],
  );
  await host.close();
});

function mentionAtStart(ana: TestClient, id: string): Promise<void> {
  const state = ana.editor();
  const link = schema.marks.link.create({
    href: `mention:agent/${id}`,
    title: null,
  });
  ana.state = state.apply(
    state.tr.insert(1, [schema.text(`@${id}`, [link]), schema.text(" ")]),
  );
  return ana.pushUntilConfirmed();
}

test("writing the same agent again on a page while its turn waits, runs or just ended starts nothing", async () => {
  const { host, ana, runtime, pageId } = await open();
  await ana.open(pageId);
  await mentionAtStart(ana, "other");
  const start = await runtime.waitFor("turn.start");
  await mentionAtStart(ana, "other");
  await runtime.receive({
    v: 1,
    type: "turn.ended",
    chatId: start.chatId,
    turnId: start.turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });
  await mentionAtStart(ana, "other");
  await mentionAtStart(ana, "third");
  await runtime.waitFor(
    "turn.start",
    (message) => message.agent.agent === "third",
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(
    starts(runtime).map((message) => message.agent.agent),
    ["other", "third"],
  );
  await host.close();
});

test("one person starts only so many agents by mention in a while", async () => {
  const { host, ana, runtime, pageId } = await open();
  for (let count = 0; count < 12; count += 1) {
    await commentOn(
      ana,
      pageId,
      `${mentionMarkdown("other", agent("other"))} item ${String(count)}`,
    );
  }
  await host.idle();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const chats = new Set(
    ana.of("chat.changed").map((message) => message.chat.id),
  );
  assert.equal(chats.size, 10);
  assert.ok(starts(runtime).length <= 8);
  await host.close();
});

test("a comment sent to an agent that also mentions it starts one turn", async () => {
  const { host, ana, runtime, pageId } = await open();
  await ana.open(pageId);
  await ana.request({
    v: 1,
    type: "comment.create",
    pageId,
    threadId: randomUUID(),
    commentId: randomUUID(),
    anchor: { quote: "Plan", before: "", after: "" },
    body: `${mentionMarkdown("other", agent("other"))} look`,
    toAgent: {
      kind: "new",
      chatId: randomUUID(),
      agent: { runtimeId: "ana-computer", agent: "other" },
    },
  });
  await runtime.waitFor("turn.start");
  await host.idle();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(starts(runtime).length, 1);
  await host.close();
});

test("a job an agent creates still runs when a person starts it, even when agents may not hand off", async () => {
  const { host, ana, runtime, pageId } = await open(0);
  await commentOn(ana, pageId, `${mentionMarkdown("fake", agent("fake"))} go`);
  const start = await runtime.waitFor("turn.start");
  await callTool(runtime, start, "create_job", {
    name: "Later",
    instructions: "Sum up the plan later.",
  });
  const job = await eventually(() =>
    ana.of("job.changed").find((message) => message.job.name === "Later"),
  );
  await ana.request({
    v: 1,
    type: "job.runNow",
    jobId: job.job.id,
    turnId: randomUUID(),
  });
  await runtime.waitFor(
    "turn.start",
    (message) => message.input.kind === "job",
  );
  await host.close();
});

test("one person's page mention does not hold back another person's", async () => {
  const { host, ana, runtime, pageId } = await open();
  const bo = new TestClient(host, "bo-tab", "Bo", "bo");
  await bo.joined;
  const boRuntime = await FakeRuntime.attach(
    host,
    { userId: "bo", name: "Bo" },
    "bo-computer",
    {
      ...fakeRuntimeStatus,
      agents: fakeRuntimeStatus.agents.flatMap((base) =>
        agents.map((id) => ({ ...base, id, name: id })),
      ),
    },
  );
  await ana.open(pageId);
  await mentionAtStart(ana, "other");
  await runtime.waitFor("turn.start");
  await bo.open(pageId);
  await mentionAtStart(bo, "other");
  const started = await boRuntime.waitFor("turn.start");
  assert.equal(started.startedBy.userId, "bo");
  await host.close();
});
