import { agentChoice, ids } from "./examples";

export const jobIds = {
  job: "c4d5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f",
  chat: "d5e6f7a8-b9c0-4d1e-8f2a-3b4c5d6e7f8a",
};

const job = { v: 1, jobId: jobIds.job };

export const jobFile = {
  id: jobIds.job,
  name: "Morning digest",
  owner: "ana",
  chatId: jobIds.chat,
  prompt: "Summarize yesterday's changes to Roadmap in Daily notes.",
  schedule: { cron: "0 9 * * 1-5", timeZone: "Europe/Berlin" },
  paused: false,
  webhook: "k3Jd8sLq0Zp2Xw9a",
  since: ids.at,
};

export const jobView = {
  ...Object.fromEntries(
    Object.entries(jobFile).filter(([key]) => key !== "webhook"),
  ),
  webhookPath: `/hooks/${ids.workspace}/${jobIds.job}/03rMqAgEi1UThRXIfsJ9I93Vhuevttdr`,
  nextRunAt: "2026-12-16T08:00:00.000Z",
};

export const jobClientMessages = [
  {
    ...job,
    type: "job.create",
    chatId: jobIds.chat,
    agent: agentChoice,
    name: "Morning digest",
    prompt: "Summarize yesterday's changes.",
    schedule: { cron: "0 9 * * 1-5", timeZone: "Europe/Berlin" },
  },
  {
    ...job,
    type: "job.create",
    chatId: jobIds.chat,
    agent: agentChoice,
    name: "Triage issues",
    prompt: "File each new issue under Inbox.",
    schedule: null,
  },
  {
    ...job,
    type: "job.edit",
    name: "Evening digest",
    prompt: "Summarize today's changes.",
    schedule: { cron: "30 18 * * *", timeZone: "UTC" },
  },
  { ...job, type: "job.pause", paused: true },
  { ...job, type: "job.webhook", enabled: true },
  { ...job, type: "job.runNow", turnId: ids.turn },
  { ...job, type: "job.delete" },
];

export const jobServerMessages = [
  { v: 1, type: "jobs.listed", jobs: [jobView] },
  { v: 1, type: "jobs.listed", jobs: [] },
  {
    v: 1,
    type: "job.changed",
    job: { ...jobView, schedule: null, webhookPath: null, nextRunAt: null },
  },
  { ...job, type: "job.removed" },
];

export const jobTriggers = [
  {
    kind: "job",
    jobId: jobIds.job,
    job: "Morning digest",
    prompt: "Summarize yesterday's changes.",
    scheduledFor: ids.at,
  },
  {
    kind: "job",
    jobId: jobIds.job,
    job: "Morning digest",
    prompt: "Summarize yesterday's changes.",
    scheduledFor: null,
  },
  {
    kind: "webhook",
    jobId: jobIds.job,
    job: "Triage issues",
    prompt: "File each new issue under Inbox.",
    payload: '{"issue":42}',
  },
];
