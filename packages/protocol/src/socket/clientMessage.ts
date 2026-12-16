import { z } from "zod";
import {
  agentIdSchema,
  chatIdSchema,
  pageIdSchema,
  workspaceIdSchema,
} from "../ids";
import { stepJsonSchema } from "../files/logLine";
import { versionField } from "./envelope";

const selectionSchema = z.strictObject({
  anchor: z.int().nonnegative(),
  head: z.int().nonnegative(),
});

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...versionField,
    type: z.literal("workspace.join"),
    workspaceId: workspaceIdSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.subscribe"),
    pageId: pageIdSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.unsubscribe"),
    pageId: pageIdSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.steps"),
    pageId: pageIdSchema,
    version: z.int().nonnegative(),
    clientId: z.string().min(1),
    steps: z.array(stepJsonSchema).min(1),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("presence.update"),
    pageId: pageIdSchema,
    selection: selectionSchema.nullable(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("chat.send"),
    chatId: chatIdSchema,
    text: z.string().min(1),
    agent: agentIdSchema,
    model: z.string().min(1).optional(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("permission.answer"),
    chatId: chatIdSchema,
    requestId: z.string().min(1),
    optionId: z.string().min(1).nullable(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("question.answer"),
    chatId: chatIdSchema,
    questionId: z.string().min(1),
    answer: z.string(),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
