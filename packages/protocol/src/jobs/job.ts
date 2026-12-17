import { z } from "zod";
import { chatIdSchema, timestampSchema, userIdSchema } from "../ids";

export const webhookPayloadLimit = 64 * 1024;

export const jobIdSchema = z.uuid();

export const jobNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine(
    (name) =>
      !name.startsWith(".") &&
      !name.endsWith(".") &&
      !/[/\\:*?"<>|\p{Cc}]/u.test(name),
    "a job name is a file name: no slashes, colons or leading dots",
  );

export const jobPromptSchema = z.string().trim().min(1).max(20_000);

export const cronSchema = z
  .string()
  .trim()
  .max(100)
  .regex(/^\S+( \S+){4}$/, "a schedule is five cron fields");

export const timeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/);

export const scheduleSchema = z.strictObject({
  cron: cronSchema,
  timeZone: timeZoneSchema,
});

export const jobFileSchema = z.strictObject({
  id: jobIdSchema,
  name: jobNameSchema,
  owner: userIdSchema,
  chatId: chatIdSchema,
  prompt: jobPromptSchema,
  schedule: scheduleSchema.nullable(),
  paused: z.boolean(),
  webhook: z
    .string()
    .regex(/^[A-Za-z0-9_-]{16,64}$/)
    .nullable(),
  since: timestampSchema,
  hops: z.int().positive().max(64).optional(),
});

export const jobViewSchema = jobFileSchema.omit({ webhook: true }).extend({
  webhookPath: z
    .string()
    .regex(/^\/hooks\/[0-9a-f-]+\/[0-9a-f-]+\/[A-Za-z0-9_-]+$/)
    .nullable(),
  nextRunAt: timestampSchema.nullable(),
});

export type Schedule = z.infer<typeof scheduleSchema>;
export type JobFile = z.infer<typeof jobFileSchema>;
export type JobView = z.infer<typeof jobViewSchema>;
