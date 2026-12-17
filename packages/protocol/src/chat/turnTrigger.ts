import { z } from "zod";
import {
  commentIdSchema,
  pageIdSchema,
  threadIdSchema,
  timestampSchema,
  turnIdSchema,
} from "../ids";
import { commentAnchorSchema } from "../files/threadsFile";
import {
  jobIdSchema,
  jobNameSchema,
  jobPromptSchema,
  webhookPayloadLimit,
} from "../jobs/job";

export const messageTextSchema = z.string().trim().min(1).max(100_000);

export const chatContextSchema = z.strictObject({
  pageId: pageIdSchema,
  selection: commentAnchorSchema.nullable(),
});

const chainField = { chain: turnIdSchema.optional() };

const jobRun = {
  jobId: jobIdSchema,
  job: jobNameSchema,
  prompt: jobPromptSchema,
  ...chainField,
};

export const turnTriggerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("message"),
    text: messageTextSchema,
    context: chatContextSchema.nullable(),
  }),
  z.strictObject({
    kind: z.literal("comment"),
    pageId: pageIdSchema,
    threadId: threadIdSchema,
    commentId: commentIdSchema,
    text: z.string().min(1).max(20_000),
  }),
  z.strictObject({
    kind: z.literal("mention"),
    pageId: pageIdSchema,
    threadId: threadIdSchema.nullable(),
    commentId: commentIdSchema.nullable(),
    by: z.string().min(1).max(200),
    text: z.string().min(1).max(20_000),
    ...chainField,
  }),
  z.strictObject({
    kind: z.literal("job"),
    ...jobRun,
    scheduledFor: timestampSchema.nullable(),
  }),
  z.strictObject({
    kind: z.literal("webhook"),
    ...jobRun,
    payload: z.string().max(webhookPayloadLimit),
  }),
]);

export type ChatContext = z.infer<typeof chatContextSchema>;
export type TurnTrigger = z.infer<typeof turnTriggerSchema>;
