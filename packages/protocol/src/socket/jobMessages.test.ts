import { clientMessageSchema } from "./clientMessage";
import { serverMessageSchema } from "./serverMessage";
import { savedChatEventSchema } from "../chat/chatEvent";
import { agentChoice, ids, testExamples } from "../testing/examples";
import {
  jobClientMessages,
  jobIds,
  jobServerMessages,
  jobView,
} from "../testing/jobExamples";
import { webhookPayloadLimit } from "../jobs/job";

const job = { v: 1, jobId: jobIds.job };
const create = {
  ...job,
  type: "job.create",
  chatId: jobIds.chat,
  agent: agentChoice,
  name: "Digest",
  prompt: "Summarize.",
  schedule: null,
};

testExamples("job client message", clientMessageSchema, {
  accepts: jobClientMessages,
  rejects: [
    { ...create, jobId: "digest" },
    { ...create, chatId: undefined },
    { ...create, agent: undefined },
    { ...create, name: "a/b" },
    { ...create, prompt: "" },
    { ...create, schedule: { cron: "every day", timeZone: "UTC" } },
    { ...create, owner: "ben" },
    { ...job, type: "job.edit", name: "Digest", prompt: "Go" },
    { ...job, type: "job.pause" },
    { ...job, type: "job.webhook", enabled: "yes" },
    { ...job, type: "job.runNow" },
    { v: 1, type: "job.delete" },
  ],
});

testExamples("job server message", serverMessageSchema, {
  accepts: jobServerMessages,
  rejects: [
    { v: 1, type: "jobs.listed" },
    {
      v: 1,
      type: "job.changed",
      job: { ...jobView, webhook: "k3Jd8sLq0Zp2Xw9a" },
    },
    { v: 1, type: "job.removed" },
  ],
});

const queued = {
  type: "turn.queued",
  turnId: ids.turn,
  at: ids.at,
  startedBy: "ana",
  agent: agentChoice,
};
const run = { jobId: jobIds.job, job: "Digest", prompt: "Summarize." };

testExamples("job run in a chat", savedChatEventSchema, {
  accepts: [
    { ...queued, trigger: { kind: "job", ...run, scheduledFor: null } },
    { ...queued, trigger: { kind: "webhook", ...run, payload: "" } },
  ],
  rejects: [
    { ...queued, trigger: { kind: "job", ...run } },
    { ...queued, trigger: { kind: "job", job: "Digest", scheduledFor: null } },
    {
      ...queued,
      trigger: { kind: "webhook", ...run, payload: { issue: 42 } },
    },
    {
      ...queued,
      trigger: {
        kind: "webhook",
        ...run,
        payload: "x".repeat(webhookPayloadLimit + 1),
      },
    },
  ],
});
