import assert from "node:assert/strict";
import { test } from "node:test";
import type { JobView } from "@conotes/protocol";
import type { OutgoingMessage } from "../connection/messages";
import { createJobs, fieldsProblem, jobOfChat } from "./jobs";

const job: JobView = {
  id: "00000000-0000-4000-8000-000000000101",
  name: "Morning digest",
  owner: "me",
  chatId: "00000000-0000-4000-8000-000000000102",
  prompt: "Summarize.",
  schedule: { cron: "0 9 * * 1-5", timeZone: "UTC" },
  paused: false,
  since: "2026-12-16T10:00:00.000Z",
  webhookPath: null,
  nextRunAt: "2026-12-17T09:00:00.000Z",
};

function harness() {
  const sent: OutgoingMessage[] = [];
  let next = 0;
  const jobs = createJobs({
    send: (message) => sent.push(message),
    newId: () => {
      next += 1;
      return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
    },
  });
  return { jobs, sent };
}

test("jobs follow the server's list, changes and removals", () => {
  const { jobs } = harness();
  jobs.receive({ v: 1, type: "jobs.listed", jobs: [job] });
  assert.equal(jobOfChat(jobs.state.get(), job.chatId)?.name, "Morning digest");
  jobs.receive({ v: 1, type: "job.changed", job: { ...job, paused: true } });
  assert.equal(jobs.state.get().jobs.get(job.id)?.paused, true);
  jobs.receive({ v: 1, type: "job.removed", jobId: job.id });
  assert.equal(jobs.state.get().jobs.size, 0);
});

test("a refused job request is kept until the job changes or it is dismissed", () => {
  const { jobs } = harness();
  const refuse = (): void => {
    jobs.receive({
      v: 1,
      type: "error",
      code: "forbidden",
      message: "Only editors can set up jobs",
      request: "job.create",
      id: job.id,
    });
  };
  refuse();
  assert.equal(
    jobs.state.get().refused.get(job.id),
    "Only editors can set up jobs",
  );
  jobs.receive({ v: 1, type: "job.changed", job });
  assert.equal(jobs.state.get().refused.size, 0);
  refuse();
  jobs.forgetRefusal(job.id);
  assert.equal(jobs.state.get().refused.size, 0);
  jobs.receive({
    v: 1,
    type: "error",
    code: "forbidden",
    message: "No",
    request: "chat.send",
    id: job.id,
  });
  assert.equal(jobs.state.get().refused.size, 0);
});

test("creating a job names its chat up front and can turn on its webhook", () => {
  const { jobs, sent } = harness();
  const agent = { runtimeId: "mac", agent: "fake" };
  const created = jobs.create(
    { name: "Triage", prompt: "File issues.", schedule: null },
    agent,
    true,
  );
  assert.deepEqual(sent, [
    {
      type: "job.create",
      jobId: created.jobId,
      chatId: created.chatId,
      agent,
      name: "Triage",
      prompt: "File issues.",
      schedule: null,
    },
    { type: "job.webhook", jobId: created.jobId, enabled: true },
  ]);
  jobs.runNow(created.jobId);
  assert.equal(sent.at(-1)?.type, "job.runNow");
});

test("the job form names what the server would refuse, as a sentence", () => {
  const fields = {
    name: "Digest",
    prompt: "Summarize.",
    schedule: { cron: "0 9 * * *", timeZone: "UTC" },
  };
  assert.equal(fieldsProblem(fields), null);
  assert.equal(fieldsProblem({ ...fields, name: "" }), null);
  assert.equal(
    fieldsProblem({ ...fields, name: "Daily/digest" }),
    "A job name is a file name: no slashes, colons or leading dots.",
  );
  assert.equal(
    fieldsProblem({
      ...fields,
      schedule: { cron: "@daily", timeZone: "UTC" },
    }),
    "A schedule is five cron fields.",
  );
});
