import { z } from "zod";
import {
  chatIdSchema,
  commentIdSchema,
  pageIdSchema,
  threadIdSchema,
} from "../ids";
import { commentAnchorSchema, threadSchema } from "../files/threadsFile";
import { agentChoiceSchema } from "../runtimes/runtimeStatus";
import { versionField } from "./envelope";

const commentBodySchema = z.string().trim().min(1).max(20_000);

export const agentTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("chat"), chatId: chatIdSchema }),
  z.strictObject({
    kind: z.literal("new"),
    chatId: chatIdSchema,
    agent: agentChoiceSchema,
  }),
]);

export const threadViewSchema = threadSchema.extend({
  range: z
    .strictObject({ from: z.int().nonnegative(), to: z.int().nonnegative() })
    .nullable(),
});

const commentFields = {
  ...versionField,
  pageId: pageIdSchema,
  threadId: threadIdSchema,
};

export const commentClientMessageSchemas = [
  z.strictObject({
    ...commentFields,
    type: z.literal("comment.create"),
    commentId: commentIdSchema,
    anchor: commentAnchorSchema,
    body: commentBodySchema,
    toAgent: agentTargetSchema.nullable(),
  }),
  z.strictObject({
    ...commentFields,
    type: z.literal("comment.reply"),
    commentId: commentIdSchema,
    body: commentBodySchema,
    toAgent: agentTargetSchema.nullable(),
  }),
  z.strictObject({
    ...commentFields,
    type: z.literal("thread.resolve"),
    resolved: z.boolean(),
  }),
] as const;

const pageVersion = {
  ...versionField,
  pageId: pageIdSchema,
  version: z.int().nonnegative(),
};

export const commentServerMessageSchemas = [
  z.strictObject({
    ...pageVersion,
    type: z.literal("threads.listed"),
    threads: z.array(threadViewSchema),
  }),
  z.strictObject({
    ...pageVersion,
    type: z.literal("thread.changed"),
    thread: threadViewSchema,
  }),
] as const;

export type AgentTarget = z.infer<typeof agentTargetSchema>;
export type ThreadView = z.infer<typeof threadViewSchema>;
