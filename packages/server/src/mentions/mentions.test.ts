import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mentionMarkdown } from "@conotes/core";
import {
  agent,
  agentReplies,
  callTool,
  commentOn,
  makeJob,
  openMentions as open,
  settle,
  starts,
} from "../testing/mentionHost";
import { eventually } from "../testing/workspaceFolder";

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

test("a chain of agents stops at the computer's budget and leaves a note", async () => {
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
  assert.match(note.body, /agents already started 2 turns from this request/);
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
  assert.match(note.body, /only people start agents/);
  await makeJob(ana);
  await callTool(runtime, start, "run_job", { job: "Digest" });
  const refused = await runtime.waitFor(
    "tool.result",
    (message) => message.isError,
  );
  assert.match(refused.text, /only people start agents/);
  assert.equal(starts(runtime).length, 1);
  await host.close();
});

test("a job an agent runs draws from the same budget as what the job hands on", async () => {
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

function notes(ana: Awaited<ReturnType<typeof open>>["ana"]): string[] {
  return [
    ...new Map(
      ana
        .of("thread.changed")
        .flatMap((message) => message.thread.comments)
        .filter((comment) => comment.body.includes("did not hand this"))
        .map((comment) => [comment.id, comment.body]),
    ).values(),
  ];
}

test("agents fanning out share one budget for everything a person started", async () => {
  const { host, ana, runtime, pageId } = await open(7);
  await commentOn(ana, pageId, `${mentionMarkdown("fake", agent("fake"))} go`);
  const first = await runtime.waitFor("turn.start");
  const handTo = (names: string[]): string =>
    names.map((name) => mentionMarkdown(name, agent(name))).join(" ");
  await agentReplies(
    runtime,
    first,
    handTo(["other", "third", "fourth", "fifth", "sixth"]),
  );
  await eventually(() => starts(runtime).length === 6);
  const startOf = (name: string) =>
    runtime.waitFor("turn.start", (message) => message.agent.agent === name);
  await agentReplies(
    runtime,
    await startOf("other"),
    handTo(["seventh", "eighth"]),
  );
  await eventually(() => starts(runtime).length === 8);
  await agentReplies(runtime, await startOf("third"), handTo(["seventh"]));
  await agentReplies(runtime, await startOf("fourth"), handTo(["fake"]));
  await eventually(() => notes(ana).length === 1);
  await settle(host);
  assert.equal(notes(ana).length, 1);
  assert.match(notes(ana)[0] ?? "", /agents already started 7 turns/);
  assert.equal(starts(runtime).length, 8);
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
    toAgent: { agent: { runtimeId: "ana-computer", agent: "other" } },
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

test("an agent out of budget leaves one note per page and opens no thread per mention", async () => {
  const { host, ana, runtime, pageId } = await open(0);
  await commentOn(ana, pageId, `${mentionMarkdown("fake", agent("fake"))} go`);
  const start = await runtime.waitFor("turn.start");
  const handTo = (name: string): string =>
    `Ask ${mentionMarkdown(name, agent(name))} about ${name}`;
  await runtime.receive({
    v: 1,
    type: "file.changed",
    path: "Plan.md",
    baseVersion: null,
    content: `Plan for the week\n\n${["other", "third", "fourth"].map(handTo).join("\n\n")}\n`,
    before: "Plan for the week\n",
    by: { chatId: start.chatId, turnId: start.turnId, editId: "fan-out" },
  });
  await eventually(() => notes(ana).length === 1);
  await agentReplies(runtime, start, handTo("fifth"));
  await settle(host);
  const threads = new Set(
    ana.of("thread.changed").map((message) => message.thread.id),
  );
  assert.equal(threads.size, 2);
  assert.equal(notes(ana).length, 1);
  assert.equal(starts(runtime).length, 1);
  await host.close();
});
