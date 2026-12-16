import { z } from "zod";
import {
  agentIdSchema,
  pageIdSchema,
  threadIdSchema,
  timestampSchema,
  turnIdSchema,
  userIdSchema,
  workspacePathSchema,
} from "../ids";

const eventBase = {
  turnId: turnIdSchema,
  at: timestampSchema,
};

const idSchema = z.string().min(1).max(200);

export const turnTriggerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("message"), text: z.string().min(1) }),
  z.strictObject({
    kind: z.literal("comment"),
    pageId: pageIdSchema,
    threadId: threadIdSchema,
    text: z.string().min(1),
  }),
  z.strictObject({ kind: z.literal("job"), job: z.string().min(1) }),
  z.strictObject({
    kind: z.literal("webhook"),
    job: z.string().min(1),
    payload: z.unknown(),
  }),
]);

export const stepKindSchema = z.enum([
  "read",
  "edit",
  "delete",
  "move",
  "search",
  "execute",
  "think",
  "fetch",
  "switch_mode",
  "other",
]);

export const permissionOptionSchema = z.strictObject({
  optionId: idSchema,
  name: z.string().min(1),
  kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]),
});

export const stopReasonSchema = z.enum([
  "end_turn",
  "max_tokens",
  "max_turn_requests",
  "refusal",
  "cancelled",
]);

export const savedChatEventSchemas = [
  z.strictObject({
    type: z.literal("turn.started"),
    ...eventBase,
    startedBy: userIdSchema,
    agent: agentIdSchema,
    model: z.string().min(1).optional(),
    trigger: turnTriggerSchema,
  }),
  z.strictObject({ type: z.literal("text"), ...eventBase, text: z.string() }),
  z.strictObject({
    type: z.literal("step.started"),
    ...eventBase,
    stepId: idSchema,
    title: z.string(),
    kind: stepKindSchema,
  }),
  z.strictObject({
    type: z.literal("step.finished"),
    ...eventBase,
    stepId: idSchema,
    status: z.enum(["completed", "failed"]),
  }),
  z.strictObject({
    type: z.literal("edit.started"),
    ...eventBase,
    editId: idSchema,
    path: workspacePathSchema,
  }),
  z.strictObject({
    type: z.literal("edit.applied"),
    ...eventBase,
    editId: idSchema,
    path: workspacePathSchema,
    version: z.int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal("edit.rejected"),
    ...eventBase,
    editId: idSchema,
    path: workspacePathSchema,
    reason: z.string().min(1),
  }),
  z.strictObject({
    type: z.literal("artifact.written"),
    ...eventBase,
    path: workspacePathSchema,
  }),
  z.strictObject({
    type: z.literal("permission.asked"),
    ...eventBase,
    requestId: idSchema,
    title: z.string().min(1),
    options: z.array(permissionOptionSchema).min(1),
  }),
  z.strictObject({
    type: z.literal("permission.answered"),
    ...eventBase,
    requestId: idSchema,
    optionId: idSchema.nullable(),
    answeredBy: userIdSchema,
  }),
  z.strictObject({
    type: z.literal("question.asked"),
    ...eventBase,
    questionId: idSchema,
    text: z.string().min(1),
    choices: z.array(z.string().min(1)).optional(),
  }),
  z.strictObject({
    type: z.literal("question.answered"),
    ...eventBase,
    questionId: idSchema,
    answer: z.string(),
    answeredBy: userIdSchema,
  }),
  z.strictObject({
    type: z.literal("source.found"),
    ...eventBase,
    url: z.url(),
    title: z.string().optional(),
  }),
  z.strictObject({
    type: z.literal("turn.finished"),
    ...eventBase,
    stopReason: stopReasonSchema,
  }),
  z.strictObject({
    type: z.literal("turn.failed"),
    ...eventBase,
    error: z.string().min(1),
  }),
] as const;

export const liveChatEventSchemas = [
  z.strictObject({
    type: z.literal("text.delta"),
    ...eventBase,
    delta: z.string(),
  }),
  z.strictObject({
    type: z.literal("edit.writing"),
    ...eventBase,
    editId: idSchema,
    path: workspacePathSchema,
    delta: z.string(),
  }),
  z.strictObject({
    type: z.literal("artifact.writing"),
    ...eventBase,
    path: workspacePathSchema,
    delta: z.string(),
  }),
] as const;

export const savedChatEventSchema = z.discriminatedUnion(
  "type",
  savedChatEventSchemas,
);
export const liveChatEventSchema = z.discriminatedUnion(
  "type",
  liveChatEventSchemas,
);
export const chatEventSchema = z.discriminatedUnion("type", [
  ...savedChatEventSchemas,
  ...liveChatEventSchemas,
]);

export type SavedChatEvent = z.infer<typeof savedChatEventSchema>;
export type LiveChatEvent = z.infer<typeof liveChatEventSchema>;
export type ChatEvent = z.infer<typeof chatEventSchema>;
export type TurnTrigger = z.infer<typeof turnTriggerSchema>;
