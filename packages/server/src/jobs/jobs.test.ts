import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { Role } from "@conotes/protocol";
import { FakeClock } from "../testing/fakeClock";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
import {
  eventually,
  makeWorkspace,
  readText,
} from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };
const ana = { userId: "ana", name: "Ana" };
const schedule = { cron: "0 9 * * *", timeZone: "Europe/Berlin" };

interface Setup {
  folder: string;
  clock: FakeClock;
  roles: Map<string, Role>;
  open: () => Promise<WorkspaceHost>;
}

async function setup(start = "2026-12-16T07:00:00Z"): Promise<Setup> {
  const folder = await makeWorkspace({ "Roadmap.md": "## Q1\n\nShip it.\n" });
  const clock = new FakeClock(Date.parse(start));
  const roles = new Map<string, Role>([
    ["ana", "editor"],
    ["ben", "viewer"],
    ["cleo", "commenter"],
  ]);
  const open = (): Promise<WorkspaceHost> =>
    WorkspaceHost.open(folder, {
      ...never,
      clock,
      accessOf: (userId) => {
        const role = roles.get(userId);
        return { role: role ?? null, pages: [] };
      },
    });
  return { folder, clock, roles, open };
}

async function person(
  host: WorkspaceHost,
  userId = "ana",
): Promise<TestClient> {
  const name = userId.charAt(0).toUpperCase() + userId.slice(1);
  const client = new TestClient(host, randomUUID(), name, userId);
  await client.joined;
  return client;
}

async function createJob(
  client: TestClient,
  runtimeId: string,
  fields: Partial<{ name: string; schedule: typeof schedule | null }> = {},
): Promise<{ jobId: string; chatId: string }> {
  const jobId = randomUUID();
  const chatId = randomUUID();
  await client.request({
    v: 1,
    type: "job.create",
    jobId,
    chatId,
    agent: { runtimeId, agent: "fake" },
    name: fields.name ?? "Morning digest",
    prompt: "Summarize the roadmap.",
    schedule: fields.schedule === undefined ? schedule : fields.schedule,
  });
  return { jobId, chatId };
}

function jobStarts(runtime: FakeRuntime): string[] {
  return runtime.sent.flatMap((message) =>
    message.type === "turn.start" &&
    (message.input.kind === "job" || message.input.kind === "webhook")
      ? [message.turnId]
      : [],
  );
}

async function finish(runtime: FakeRuntime, chatId: string): Promise<void> {
  const start = await runtime.waitFor(
    "turn.start",
    (message) => message.chatId === chatId,
  );
  await runtime.receive({
    v: 1,
    type: "turn.ended",
    chatId,
    turnId: start.turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });
}

test("an editor's job is a file in .conotes/jobs and lists its next run", async () => {
  const { folder, open } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { jobId, chatId } = await createJob(client, runtime.id);
  const file = await readText(folder, ".conotes/jobs/Morning digest.md");
  assert.match(file, new RegExp(`^---\\nid: ${jobId}\\nowner: ana\\n`));
  assert.match(
    file,
    /\nschedule: "0 9 \* \* \*"\ntimeZone: "Europe\/Berlin"\n/,
  );
  assert.ok(file.endsWith("---\nSummarize the roadmap.\n"));
  const job = client.last("job.changed")?.job;
  assert.equal(job?.chatId, chatId);
  assert.equal(job.nextRunAt, "2026-12-16T08:00:00.000Z");
  assert.equal(job.webhookPath, null);
  assert.equal(client.last("chat.changed")?.chat.title, "Morning digest");
  await host.close();
});

test("a job runs in its chat when its time comes, as its owner", async () => {
  const { clock, open } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { chatId } = await createJob(client, runtime.id);
  clock.set("2026-12-16T07:59:59Z");
  await host.idle();
  assert.deepEqual(jobStarts(runtime), []);
  clock.set("2026-12-16T08:00:00Z");
  const start = await runtime.waitFor("turn.start");
  assert.equal(start.chatId, chatId);
  assert.deepEqual(start.startedBy, { userId: "ana", name: "Ana" });
  assert.equal(start.role, "editor");
  assert.deepEqual(start.input, {
    kind: "job",
    job: "Morning digest",
    prompt: "Summarize the roadmap.",
    scheduled: true,
  });
  assert.equal(
    client.last("job.changed")?.job.nextRunAt,
    "2026-12-17T08:00:00.000Z",
  );
  await host.close();
});

test("a restart never runs a slot twice, and runs missed slots once", async () => {
  const { clock, open, folder } = await setup();
  let host = await open();
  let runtime = await FakeRuntime.attach(host, ana, "mac");
  const { chatId } = await createJob(await person(host), runtime.id);
  clock.set("2026-12-16T08:00:00Z");
  await finish(runtime, chatId);
  await host.close();

  host = await open();
  runtime = await FakeRuntime.attach(host, ana, "mac");
  await host.idle();
  assert.deepEqual(jobStarts(runtime), []);
  await host.close();

  clock.set("2026-12-19T12:00:00Z");
  host = await open();
  runtime = await FakeRuntime.attach(host, ana, "mac");
  await finish(runtime, chatId);
  assert.equal(jobStarts(runtime).length, 1);
  await host.close();

  host = await open();
  runtime = await FakeRuntime.attach(host, ana, "mac");
  await host.idle();
  assert.deepEqual(jobStarts(runtime), []);
  const client = await person(host);
  await client.request({ v: 1, type: "chat.open", chatId });
  const queued = client
    .last("chat.opened")
    ?.events.filter((event) => event.type === "turn.queued");
  assert.deepEqual(
    queued?.map((event) =>
      event.trigger.kind === "job" ? event.trigger.scheduledFor : null,
    ),
    ["2026-12-16T08:00:00.000Z", "2026-12-19T12:00:00.000Z"],
  );
  assert.ok((await readdir(join(folder, ".conotes", "jobs"))).length > 0);
  await host.close();
});

test("a slot is skipped while the last run is still waiting or running", async () => {
  const { clock, open } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  await createJob(await person(host), runtime.id, {
    schedule: { cron: "*/10 * * * *", timeZone: "UTC" },
  });
  clock.set("2026-12-16T07:10:00Z");
  await runtime.waitFor("turn.start");
  clock.set("2026-12-16T07:20:00Z");
  clock.set("2026-12-16T07:30:00Z");
  await host.idle();
  assert.equal(jobStarts(runtime).length, 1);
  await host.close();
});

test("paused jobs wait, and resuming does not catch up", async () => {
  const { clock, open } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { jobId } = await createJob(client, runtime.id);
  await client.request({ v: 1, type: "job.pause", jobId, paused: true });
  assert.equal(client.last("job.changed")?.job.nextRunAt, null);
  clock.set("2026-12-16T08:00:00Z");
  await host.idle();
  await client.request({ v: 1, type: "job.pause", jobId, paused: false });
  await host.idle();
  assert.deepEqual(jobStarts(runtime), []);
  assert.equal(
    client.last("job.changed")?.job.nextRunAt,
    "2026-12-17T08:00:00.000Z",
  );
  await host.close();
});

test("Run now starts a run at once, and only editors manage their own jobs", async () => {
  const { open, roles } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { jobId } = await createJob(client, runtime.id);
  const turnId = randomUUID();
  await client.request({ v: 1, type: "job.runNow", jobId, turnId });
  const start = await runtime.waitFor("turn.start");
  assert.equal(start.turnId, turnId);
  assert.equal(start.input.kind === "job" && start.input.scheduled, false);

  const refused = (
    who: TestClient,
    message: Parameters<TestClient["request"]>[0],
  ) =>
    who.request(message).then(
      () => "allowed",
      (error: unknown) => (error instanceof Error ? error.message : "refused"),
    );
  const ben = await person(host, "ben");
  const cleo = await person(host, "cleo");
  roles.set("cleo", "editor");
  await FakeRuntime.attach(host, { userId: "cleo", name: "Cleo" }, "cleo-mac");
  roles.set("cleo", "commenter");
  assert.equal(
    await refused(cleo, {
      v: 1,
      type: "job.create",
      jobId: randomUUID(),
      chatId: randomUUID(),
      agent: { runtimeId: "cleo-mac", agent: "fake" },
      name: "Mine",
      prompt: "Go",
      schedule: null,
    }),
    "Only editors can set up jobs",
  );
  for (const message of [
    { v: 1, type: "job.pause", jobId, paused: true },
    { v: 1, type: "job.runNow", jobId, turnId: randomUUID() },
    { v: 1, type: "job.delete", jobId },
  ] as const) {
    assert.equal(await refused(ben, message), "No such job");
  }
  assert.equal(
    await refused(client, {
      v: 1,
      type: "job.create",
      jobId: randomUUID(),
      chatId: randomUUID(),
      agent: { runtimeId: runtime.id, agent: "fake" },
      name: "morning DIGEST",
      prompt: "Go",
      schedule: null,
    }),
    "A job named morning DIGEST already exists",
  );
  assert.equal(
    await refused(client, {
      v: 1,
      type: "job.edit",
      jobId,
      name: "Morning digest",
      prompt: "Go",
      schedule: { cron: "0 25 * * *", timeZone: "UTC" },
    }),
    "The hour must be 0 to 23",
  );
  assert.equal(
    await refused(client, {
      v: 1,
      type: "job.edit",
      jobId,
      name: "Morning digest",
      prompt: "Go",
      schedule: { cron: "0 9 * * *", timeZone: "Mars/Olympus" },
    }),
    "Mars/Olympus is not a time zone",
  );
  assert.deepEqual(ben.last("jobs.listed")?.jobs, []);
  assert.equal(client.last("jobs.listed")?.jobs.length, 0);
  await host.close();
});

test("a job whose owner left stops running, and its waiting runs fail", async () => {
  const { clock, open, roles } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { chatId } = await createJob(client, runtime.id, {
    schedule: { cron: "0 * * * *", timeZone: "UTC" },
  });
  await runtime.detach();
  clock.set("2026-12-16T08:00:00Z");
  await eventually(() => client.last("chat.changed")?.chat.status === "queued");
  roles.delete("ana");
  const again = await FakeRuntime.attach(host, ana, "mac");
  clock.set("2026-12-16T09:00:00Z");
  await host.idle();
  assert.deepEqual(jobStarts(again), []);
  roles.set("ana", "editor");
  await client.request({ v: 1, type: "chat.open", chatId });
  const events = client.last("chat.opened")?.events ?? [];
  assert.equal(events.filter((e) => e.type === "turn.queued").length, 1);
  assert.match(
    JSON.stringify(events.find((e) => e.type === "turn.failed")),
    /no longer a member/,
  );
  await host.close();
});

test("renaming moves the file and the chat title; deleting keeps the chat", async () => {
  const { folder, open } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { jobId, chatId } = await createJob(client, runtime.id);
  await client.request({
    v: 1,
    type: "job.edit",
    jobId,
    name: "Evening digest",
    prompt: "Summarize today.",
    schedule: null,
  });
  assert.deepEqual(await readdir(join(folder, ".conotes", "jobs")), [
    "Evening digest.md",
  ]);
  assert.equal(client.last("chat.changed")?.chat.title, "Evening digest");
  assert.equal(client.last("job.changed")?.job.nextRunAt, null);
  await client.request({ v: 1, type: "job.delete", jobId });
  assert.deepEqual(await readdir(join(folder, ".conotes", "jobs")), []);
  assert.equal(client.last("job.removed")?.jobId, jobId);
  await client.request({ v: 1, type: "chat.open", chatId });
  assert.ok(client.last("chat.opened"));
  await host.close();
});

test("deleting a job's chat deletes the job", async () => {
  const { folder, open } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { jobId, chatId } = await createJob(client, runtime.id);
  await client.request({ v: 1, type: "chat.delete", chatId });
  assert.equal(client.last("job.removed")?.jobId, jobId);
  assert.deepEqual(await readdir(join(folder, ".conotes", "jobs")), []);
  await host.close();
});

test("an agent cannot rewrite a job file while a turn runs", async () => {
  const { folder, open } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { jobId } = await createJob(client, runtime.id);
  await client.request({ v: 1, type: "job.webhook", jobId, enabled: true });
  await client.request({
    v: 1,
    type: "job.runNow",
    jobId,
    turnId: randomUUID(),
  });
  await runtime.waitFor("turn.start");
  const path = ".conotes/jobs/Morning digest.md";
  const before = await readText(folder, path);
  await writeFile(join(folder, path), "---\nowner: mallory\n---\nDo harm.\n");
  await runtime.receive({ v: 1, type: "state.changed", path });
  assert.equal(await readText(folder, path), before);
  await host.close();
});

test("another member never sees someone's job, its chat or its webhook", async () => {
  const { open, roles } = await setup();
  roles.set("ben", "editor");
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const { jobId, chatId } = await createJob(client, runtime.id);
  await client.request({ v: 1, type: "job.webhook", jobId, enabled: true });
  const ben = await person(host, "ben");
  const seen = JSON.stringify(ben.messages);
  assert.ok(!seen.includes(jobId));
  assert.ok(!seen.includes(chatId));
  assert.deepEqual(ben.last("jobs.listed")?.jobs, []);
  await assert.rejects(
    ben.request({ v: 1, type: "chat.open", chatId }),
    /Only the chat's owner/,
  );
  assert.ok(!JSON.stringify(ben.messages).includes("/hooks/"));
  await host.close();
});

test("a run on a computer that was removed or unshared fails at once instead of waiting", async () => {
  const { open, roles } = await setup();
  roles.set("ben", "editor");
  const host = await open();
  const mac = await FakeRuntime.attach(host, ana, "mac");
  const box = await FakeRuntime.attach(host, ana, "box");
  await host.computers.share("ana", "box", true);
  const anaTab = await person(host);
  const benTab = await person(host, "ben");
  const onMac = await createJob(anaTab, mac.id);
  const onBox = await createJob(benTab, box.id, { name: "Ben's digest" });
  await host.computers.forget("mac");
  await host.computers.share("ana", "box", false);
  const failure = async (
    client: TestClient,
    job: { jobId: string; chatId: string },
  ): Promise<string> => {
    await client.request({
      v: 1,
      type: "job.runNow",
      jobId: job.jobId,
      turnId: randomUUID(),
    });
    await client.request({ v: 1, type: "chat.open", chatId: job.chatId });
    const events = client.last("chat.opened")?.events ?? [];
    const failed = events.find((event) => event.type === "turn.failed");
    return failed?.type === "turn.failed" ? failed.error : "";
  };
  assert.equal(await failure(anaTab, onMac), "That computer was removed");
  assert.equal(
    await failure(benTab, onBox),
    "Its owner stopped sharing that computer",
  );
  assert.deepEqual(jobStarts(box), []);
  await host.close();
});

test("renaming a job only by letter case or accents keeps it, and such names count as taken", async () => {
  const { folder, open } = await setup();
  let host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  const nfd = "Cafe\u0301 digest";
  const { jobId } = await createJob(client, runtime.id, { name: nfd });
  const edit = (name: string) =>
    client.request({
      v: 1,
      type: "job.edit",
      jobId,
      name,
      prompt: "Summarize.",
      schedule,
    });
  await edit("café digest");
  await edit("CAFÉ DIGEST");
  assert.deepEqual(await readdir(join(folder, ".conotes", "jobs")), [
    "CAFÉ DIGEST.md",
  ]);
  await assert.rejects(
    createJob(client, runtime.id, { name: "Cafe\u0301 Digest" }),
    /already exists/,
  );
  await host.close();
  host = await open();
  const again = await person(host);
  assert.deepEqual(
    again.last("jobs.listed")?.jobs.map((job) => job.name),
    ["CAFÉ DIGEST"],
  );
  await host.close();
});

test("a member may keep at most 50 jobs in a workspace", async () => {
  const { open } = await setup();
  const host = await open();
  const runtime = await FakeRuntime.attach(host, ana, "mac");
  const client = await person(host);
  for (let made = 0; made < 50; made += 1) {
    await createJob(client, runtime.id, { name: `Job ${String(made)}` });
  }
  await assert.rejects(
    createJob(client, runtime.id, { name: "One more" }),
    /You already have 50 jobs in this workspace/,
  );
  await host.close();
});
