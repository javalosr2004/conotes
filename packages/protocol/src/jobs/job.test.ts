import { jobFileSchema, jobNameSchema, jobViewSchema } from "./job";
import { ids, testExamples } from "../testing/examples";
import { jobFile, jobView } from "../testing/jobExamples";

testExamples("job name", jobNameSchema, {
  accepts: ["Morning digest", "Q1 (draft) & notes", "Ünïcode jobs"],
  rejects: ["", "  ", ".hidden", "a/b", "a\\b", "C:", "trailing.", "a\nb"],
});

testExamples("job file", jobFileSchema, {
  accepts: [
    jobFile,
    { ...jobFile, schedule: null, webhook: null, paused: true },
  ],
  rejects: [
    { ...jobFile, schedule: { cron: "0 9 * *", timeZone: "UTC" } },
    { ...jobFile, schedule: { cron: "0 9 * * * *", timeZone: "UTC" } },
    { ...jobFile, schedule: { cron: "0 9 * * *", timeZone: "../etc" } },
    { ...jobFile, schedule: "0 9 * * *" },
    { ...jobFile, webhook: 2 },
    { ...jobFile, webhook: "short" },
    { ...jobFile, prompt: " " },
    { ...jobFile, chatId: "digest" },
    { ...jobFile, since: "yesterday" },
    { ...jobFile, extra: true },
  ],
});

testExamples("job view", jobViewSchema, {
  accepts: [jobView, { ...jobView, webhookPath: null, nextRunAt: null }],
  rejects: [
    jobFile,
    { ...jobView, webhookPath: "https://example.com/hook" },
    { ...jobView, webhookPath: `/hooks/${ids.workspace}/x/../y` },
  ],
});
