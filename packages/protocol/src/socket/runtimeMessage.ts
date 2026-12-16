import { z } from "zod";
import {
  agentIdSchema,
  chatIdSchema,
  runtimeIdSchema,
  turnIdSchema,
  userIdSchema,
  workspacePathSchema,
} from "../ids";
import { chatEventSchema, turnTriggerSchema } from "../chat/chatEvent";
import { agentStateSchema } from "./serverMessage";
import { versionField } from "./envelope";

const roleSchema = z.enum(["owner", "editor", "commenter", "viewer"]);
const seqSchema = z.int().nonnegative();

export const runtimeToServerMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...versionField,
    type: z.literal("runtime.hello"),
    runtimeId: runtimeIdSchema,
    name: z.string().min(1),
    agents: z.array(
      z.strictObject({ id: agentIdSchema, state: agentStateSchema }),
    ),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("mirror.since"),
    seq: seqSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.changed"),
    path: workspacePathSchema,
    baseVersion: z.int().nonnegative().nullable(),
    content: z.string(),
    sessionId: z.string().min(1).optional(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.removed"),
    path: workspacePathSchema,
    sessionId: z.string().min(1).optional(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("chat.event"),
    chatId: chatIdSchema,
    event: chatEventSchema,
  }),
]);

export const serverToRuntimeMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...versionField,
    type: z.literal("turn.start"),
    chatId: chatIdSchema,
    turnId: turnIdSchema,
    agent: agentIdSchema,
    model: z.string().min(1).optional(),
    startedBy: userIdSchema,
    role: roleSchema,
    trigger: turnTriggerSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("turn.cancel"),
    chatId: chatIdSchema,
    turnId: turnIdSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.update"),
    seq: seqSchema,
    path: workspacePathSchema,
    content: z.string().nullable(),
    version: z.int().nonnegative().nullable(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("mirror.caughtUp"),
    seq: seqSchema,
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

export type RuntimeToServerMessage = z.infer<
  typeof runtimeToServerMessageSchema
>;
export type ServerToRuntimeMessage = z.infer<
  typeof serverToRuntimeMessageSchema
>;
