import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Role } from "@conotes/protocol";
import { FakeClock } from "../testing/fakeClock";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
import { makeWorkspace, readText } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };
const digest = {
  name: "Morning digest",
  instructions: "Summarize the roadmap.",
  cron: "0 9 * * *",
  timeZone: "Europe/Berlin",
};

interface Turn {
  runtime: FakeRuntime;
  chatId: string;
  turnId: string;
}

async function setup() {
  const folder = await makeWorkspace({ "Roadmap.md": "## Q1\n\nShip it.\n" });
  const clock = new FakeClock(Date.parse("2026-12-16T07:00:00Z"));
  const roles = new Map<string, Role | "guest">([
    ["ana", "editor"],
    ["ben", "editor"],
  ]);
  const host = await WorkspaceHost.open(folder, {
    ...never,
    clock,
    accessOf: (userId) => {
      const role = roles.get(userId) ?? null;
      return role === "guest"
        ? { role: null, pages: [{ pageId: randomUUID(), role: "editor" }] }
        : { role, pages: [] };
    },
  });
  const person = async (userId: string): Promise<TestClient> => {
    const name = userId.charAt(0).toUpperCase() + userId.slice(1);
    const client = new TestClient(host, randomUUID(), name, userId);
    await client.joined;
    return client;
  };
  return { folder, clock, roles, host, person };
}

async function startTurn(
  client: TestClient,
  runtime: FakeRuntime,
): Promise<Turn> {
  const chatId = randomUUID();
  const turnId = randomUUID();
  await client.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  await client.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Set up a job",
    context: null,
  });
  await runtime.waitFor("turn.start", (message) => message.turnId === turnId);
  return { runtime, chatId, turnId };
}

async function tool(
  turn: Turn,
  name: string,
  input: Record<string, unknown> = {},
): Promise<{ text: string; isError: boolean }> {
  const requestId = randomUUID();
  await turn.runtime.receive({
    v: 1,
    type: "tool.call",
    chatId: turn.chatId,
    turnId: turn.turnId,
    requestId,
    name,
    input,
  });
  const { text, isError } = await turn.runtime.waitFor(
    "tool.result",
    (message) => message.requestId === requestId,
  );
  return { text, isError };
}

function refused(text: string): { text: string; isError: boolean } {
  return { text, isError: true };
}

test("create_job makes a job of the person whose turn it is, shown live, that runs in its own chat", async () => {
  const { folder, clock, host, person } = await setup();
  const runtime = await FakeRuntime.attach(host, {
    userId: "ana",
    name: "Ana",
  });
  const ana = await person("ana");
  const turn = await startTurn(ana, runtime);
  assert.deepEqual(await tool(turn, "create_job", digest), {
    text: "Created the job Morning digest: Every day at 9:00 AM (cron 0 9 * * *, Europe/Berlin). Next run today at 9:00 AM Europe/Berlin time (2026-12-16T08:00:00.000Z). Runs show in its chat “Morning digest”.",
    isError: false,
  });
  const job = ana.last("job.changed")?.job;
  assert.equal(job?.owner, "ana");
  assert.notEqual(job.chatId, turn.chatId);
  assert.equal(ana.last("chat.changed")?.chat.title, "Morning digest");
  assert.match(
    await readText(folder, ".conotes/jobs/Morning digest.md"),
    /\nowner: ana\n/,
  );
  clock.set("2026-12-16T08:00:00Z");
  const run = await runtime.waitFor(
    "turn.start",
    (message) => message.chatId === job.chatId,
  );
  assert.deepEqual(run.startedBy, { userId: "ana", name: "Ana" });
  assert.deepEqual(run.agent, { runtimeId: runtime.id, agent: "fake" });
  await host.close();
});

test("a forged owner is ignored: a member's job on a shared computer is the member's", async () => {
  const { host, person } = await setup();
  const runtime = await FakeRuntime.attach(host, {
    userId: "ana",
    name: "Ana",
  });
  await runtime.share(true);
  const ana = await person("ana");
  const ben = await person("ben");
  const turn = await startTurn(ben, runtime);
  const result = await tool(turn, "create_job", { ...digest, owner: "ana" });
  assert.equal(result.isError, false);
  assert.equal(ben.last("job.changed")?.job.owner, "ben");
  assert.equal(ana.last("job.changed"), undefined);
  assert.equal(
    (
      await tool(await startTurn(ana, runtime), "update_job", {
        job: "Morning digest",
        paused: true,
      })
    ).text,
    "There is no job named Morning digest. The person has no jobs here yet",
  );
  await host.close();
});

test("the tools follow the same role rules as the jobs screen, and refuse guests", async () => {
  const { roles, host, person } = await setup();
  const runtime = await FakeRuntime.attach(host, {
    userId: "ana",
    name: "Ana",
  });
  const ana = await person("ana");
  const turn = await startTurn(ana, runtime);
  await tool(turn, "create_job", { ...digest, webhook: true });
  roles.set("ana", "commenter");
  assert.deepEqual(
    await tool(turn, "create_job", { ...digest, name: "Another" }),
    refused("Only editors can set up jobs"),
  );
  for (const [name, input] of [
    ["update_job", { job: "Morning digest", instructions: "Do more." }],
    ["update_job", { job: "Morning digest", cron: "0 10 * * *" }],
    ["run_job", { job: "Morning digest" }],
  ] as const) {
    assert.deepEqual(
      await tool(turn, name, input),
      refused("Only editors can set up jobs"),
      name,
    );
  }
  const paused = await tool(turn, "update_job", {
    job: "morning DIGEST",
    paused: true,
    webhook: false,
  });
  assert.match(paused.text, /^Updated the job Morning digest: .*\. Paused\. /);
  assert.doesNotMatch(paused.text, /webhook/);
  assert.deepEqual(
    await tool(turn, "update_job", { job: "Morning digest", paused: false }),
    refused("Only editors can set up jobs"),
  );
  roles.set("ana", "guest");
  assert.deepEqual(
    await tool(turn, "list_jobs"),
    refused("Guests cannot set up jobs"),
  );
  assert.deepEqual(
    await tool(turn, "delete_job", { job: "Morning digest" }),
    refused("Guests cannot set up jobs"),
  );
  await assert.rejects(
    ana.request({
      v: 1,
      type: "job.create",
      jobId: randomUUID(),
      chatId: randomUUID(),
      agent: { runtimeId: runtime.id, agent: "fake" },
      name: "Guest job",
      prompt: "Go",
      schedule: null,
    }),
    /Only members of this workspace can do that/,
  );
  roles.set("ana", "commenter");
  assert.deepEqual(await tool(turn, "delete_job", { job: "Morning digest" }), {
    text: "Deleted the job Morning digest. Its chat and past runs stay.",
    isError: false,
  });
  await host.close();
});

test("an agent lists, changes, runs and deletes its person's jobs by name", async () => {
  const { host, person } = await setup();
  const runtime = await FakeRuntime.attach(host, {
    userId: "ana",
    name: "Ana",
  });
  const ana = await person("ana");
  const turn = await startTurn(ana, runtime);
  assert.equal(
    (await tool(turn, "list_jobs")).text,
    "The person has no jobs in this workspace.",
  );
  await tool(turn, "create_job", digest);
  const changed = await tool(turn, "update_job", {
    job: "Morning digest",
    name: "Evening digest",
    cron: "30  18 * * 1-5",
    webhook: true,
  });
  assert.match(
    changed.text,
    /^Updated the job Evening digest: Weekdays at 6:30 PM \(cron 30 18 \* \* 1-5, Europe\/Berlin\)\. Next run today at 6:30 PM Europe\/Berlin time \(2026-12-16T17:30:00.000Z\)\. Its webhook: POST to \/hooks\/[\w/-]+ on this CoNotes server\. Runs show in its chat “Evening digest”\.$/,
  );
  const listed = await tool(turn, "list_jobs");
  assert.match(listed.text, /^Evening digest: Weekdays/);
  assert.match(listed.text, /\nInstructions: Summarize the roadmap\.$/);
  assert.match(
    (await tool(turn, "update_job", { job: "Evening digest", cron: null }))
      .text,
    /: no schedule, runs when started\. No run is scheduled\. /,
  );
  assert.deepEqual(await tool(turn, "run_job", { job: "Evening digest" }), {
    text: "Started a run of Evening digest. It shows in its chat “Evening digest”.",
    isError: false,
  });
  const jobChat = ana.last("job.changed")?.job.chatId;
  const run = await runtime.waitFor(
    "turn.start",
    (message) => message.chatId === jobChat,
  );
  assert.deepEqual(
    await tool({ runtime, chatId: run.chatId, turnId: run.turnId }, "run_job", {
      job: "Evening digest",
    }),
    refused("A job cannot start itself from its own chat"),
  );
  assert.deepEqual(
    await tool(turn, "delete_job", { job: "Night digest" }),
    refused(
      "There is no job named Night digest. Their jobs are Evening digest",
    ),
  );
  assert.equal(
    (await tool(turn, "delete_job", { job: "Evening digest" })).isError,
    false,
  );
  assert.equal(ana.last("job.removed")?.jobId, ana.last("job.changed")?.job.id);
  await host.close();
});

test("bad input, unknown tools and the job limit come back as tool errors", async () => {
  const { host, person } = await setup();
  const runtime = await FakeRuntime.attach(host, {
    userId: "ana",
    name: "Ana",
  });
  const ana = await person("ana");
  const turn = await startTurn(ana, runtime);
  assert.deepEqual(
    await tool(turn, "nope"),
    refused("CoNotes has no tool named nope."),
  );
  assert.match(
    (await tool(turn, "create_job", { name: "No instructions" })).text,
    /^The input does not fit create_job: .*instructions/s,
  );
  for (const [input, error] of [
    [
      { cron: "0 9 * * *" },
      "Give timeZone along with cron, such as Europe/Berlin",
    ],
    [{ timeZone: "UTC" }, "Give cron along with timeZone"],
    [{ cron: "0 25 * * *", timeZone: "UTC" }, "The hour must be 0 to 23"],
    [
      { cron: "0 9 * * *", timeZone: "Mars/Olympus" },
      "Mars/Olympus is not a time zone",
    ],
  ] as const) {
    assert.deepEqual(
      await tool(turn, "create_job", {
        name: digest.name,
        instructions: digest.instructions,
        ...input,
      }),
      refused(error),
    );
  }
  for (let made = 0; made < 50; made += 1) {
    await tool(turn, "create_job", { ...digest, name: `Job ${String(made)}` });
  }
  assert.match(
    (await tool(turn, "create_job", digest)).text,
    /^You already have 50 jobs in this workspace/,
  );
  await host.close();
});
