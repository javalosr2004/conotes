import { z } from "zod";
import {
  agentIdSchema,
  chatIdSchema,
  commentIdSchema,
  threadIdSchema,
  timestampSchema,
  turnIdSchema,
  userIdSchema,
} from "../ids";

export const anchorContextLength = 32;

export const commentAnchorSchema = z.strictObject({
  quote: z.string().min(1),
  before: z.string().max(anchorContextLength),
  after: z.string().max(anchorContextLength),
});

export const authorSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("person"),
    userId: userIdSchema,
    name: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal("agent"),
    agent: agentIdSchema,
    onBehalfOf: userIdSchema,
    name: z.string().min(1),
  }),
]);

export const commentSchema = z.strictObject({
  id: commentIdSchema,
  author: authorSchema,
  body: z.string().min(1).max(20_000),
  createdAt: timestampSchema,
  sentTo: z
    .strictObject({ chatId: chatIdSchema, turnId: turnIdSchema })
    .optional(),
});

export const threadSchema = z.strictObject({
  id: threadIdSchema,
  anchor: commentAnchorSchema,
  resolved: z.boolean(),
  comments: z.array(commentSchema).min(1),
});

export const threadsFileSchema = z.strictObject({
  threads: z.array(threadSchema),
});

export type CommentAnchor = z.infer<typeof commentAnchorSchema>;
export type Author = z.infer<typeof authorSchema>;
export type Thread = z.infer<typeof threadSchema>;
export type ThreadsFile = z.infer<typeof threadsFileSchema>;
