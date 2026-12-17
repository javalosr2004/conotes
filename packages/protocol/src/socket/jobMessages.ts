import { z } from "zod";
import { chatIdSchema, turnIdSchema } from "../ids";
import {
  jobIdSchema,
  jobNameSchema,
  jobPromptSchema,
  jobViewSchema,
  scheduleSchema,
} from "../jobs/job";
import { agentChoiceSchema } from "../runtimes/runtimeStatus";
import { versionField } from "./envelope";

const jobAddress = { ...versionField, jobId: jobIdSchema };
const jobFields = {
  name: jobNameSchema,
  prompt: jobPromptSchema,
  schedule: scheduleSchema.nullable(),
};

export const jobClientMessageSchemas = [
  z.strictObject({
    ...jobAddress,
    type: z.literal("job.create"),
    chatId: chatIdSchema,
    agent: agentChoiceSchema,
    ...jobFields,
  }),
  z.strictObject({ ...jobAddress, type: z.literal("job.edit"), ...jobFields }),
  z.strictObject({
    ...jobAddress,
    type: z.literal("job.pause"),
    paused: z.boolean(),
  }),
  z.strictObject({
    ...jobAddress,
    type: z.literal("job.webhook"),
    enabled: z.boolean(),
  }),
  z.strictObject({
    ...jobAddress,
    type: z.literal("job.runNow"),
    turnId: turnIdSchema,
  }),
  z.strictObject({ ...jobAddress, type: z.literal("job.delete") }),
] as const;

export const jobServerMessageSchemas = [
  z.strictObject({
    ...versionField,
    type: z.literal("jobs.listed"),
    jobs: z.array(jobViewSchema),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("job.changed"),
    job: jobViewSchema,
  }),
  z.strictObject({ ...jobAddress, type: z.literal("job.removed") }),
] as const;
