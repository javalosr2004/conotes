import { z } from "zod";
import { commentIdSchema, pageIdSchema, threadIdSchema } from "../ids";
import { commentAnchorSchema } from "../files/threadsFile";

export const messageTextSchema = z.string().trim().min(1).max(100_000);

export const chatContextSchema = z.strictObject({
  pageId: pageIdSchema,
  selection: commentAnchorSchema.nullable(),
});

const jobSchema = z.string().min(1).max(200);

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
  z.strictObject({ kind: z.literal("job"), job: jobSchema }),
  z.strictObject({
    kind: z.literal("webhook"),
    job: jobSchema,
    payload: z.unknown(),
  }),
]);

export type ChatContext = z.infer<typeof chatContextSchema>;
export type TurnTrigger = z.infer<typeof turnTriggerSchema>;
