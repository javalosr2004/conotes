import { z } from "zod";
import {
  chatIdSchema,
  itemIdSchema,
  pageIdSchema,
  threadIdSchema,
  timestampSchema,
  userIdSchema,
} from "../ids";
import { jobNameSchema } from "../jobs/job";

export const maxHops = 3;

const snippetSchema = z.string().max(500);
const byField = { by: z.string().min(1).max(200) };

const noticeFields = {
  id: itemIdSchema,
  at: timestampSchema,
  pageId: pageIdSchema,
  ...byField,
  text: snippetSchema,
};

export const noticeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("mention"),
    ...noticeFields,
    threadId: threadIdSchema.nullable(),
  }),
  z.strictObject({
    kind: z.literal("reply"),
    ...noticeFields,
    threadId: threadIdSchema,
  }),
]);

export const inboxFileSchema = z.strictObject({
  since: timestampSchema,
  seen: z.record(z.string().max(100), timestampSchema),
  notices: z.array(noticeSchema),
});

const chatItemFields = {
  id: itemIdSchema,
  at: timestampSchema,
  chatId: chatIdSchema,
  title: z.string().min(1).max(200),
};

export const inboxItemSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("asking"),
    ...chatItemFields,
    text: snippetSchema,
  }),
  z.strictObject({
    kind: z.literal("job"),
    ...chatItemFields,
    job: jobNameSchema,
    failed: z.boolean(),
  }),
  ...noticeSchema.options,
]);

export const seenTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("chat"), chatId: chatIdSchema }),
  z.strictObject({ kind: z.literal("page"), pageId: pageIdSchema }),
]);

export const personSchema = z.strictObject({
  userId: userIdSchema,
  name: z.string().min(1).max(200),
});

export type Notice = z.infer<typeof noticeSchema>;
export type InboxFile = z.infer<typeof inboxFileSchema>;
export type InboxItem = z.infer<typeof inboxItemSchema>;
export type SeenTarget = z.infer<typeof seenTargetSchema>;
export type Person = z.infer<typeof personSchema>;
