import { z } from "zod";
import {
  agentIdSchema,
  chatIdSchema,
  pageIdSchema,
  workspaceIdSchema,
  workspacePathSchema,
} from "../ids";
import { stepJsonSchema } from "../files/logLine";
import {
  permissionAnswerMessageSchema,
  questionAnswerMessageSchema,
} from "./answerMessages";
import { versionField } from "./envelope";

const parentSchema = workspacePathSchema.nullable();
const titleSchema = z.string().trim().min(1).max(200);

const selectionSchema = z.strictObject({
  anchor: z.int().nonnegative(),
  head: z.int().nonnegative(),
});

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...versionField,
    type: z.literal("workspace.join"),
    workspaceId: workspaceIdSchema,
    clientId: z.string().min(1).max(200),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.subscribe"),
    pageId: pageIdSchema,
    version: z.int().nonnegative().optional(),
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
    type: z.literal("page.create"),
    pageId: pageIdSchema,
    parent: parentSchema,
    title: titleSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.rename"),
    path: workspacePathSchema,
    title: titleSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.move"),
    path: workspacePathSchema,
    parent: parentSchema,
    index: z.int().nonnegative(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.trash"),
    path: workspacePathSchema,
  }),
  z.strictObject({ ...versionField, type: z.literal("trash.list") }),
  z.strictObject({
    ...versionField,
    type: z.literal("favorite.set"),
    pageId: pageIdSchema,
    favorite: z.boolean(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("trash.restore"),
    trashId: z.uuid(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("search.query"),
    query: z.string().max(200),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("history.list"),
    pageId: pageIdSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("history.read"),
    pageId: pageIdSchema,
    entryId: z.string().min(1),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("history.restore"),
    pageId: pageIdSchema,
    entryId: z.string().min(1),
  }),
  permissionAnswerMessageSchema,
  questionAnswerMessageSchema,
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
