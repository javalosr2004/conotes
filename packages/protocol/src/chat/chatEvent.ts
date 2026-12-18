import { z } from "zod";
import {
  agentIdSchema,
  itemIdSchema,
  pageIdSchema,
  runtimeIdSchema,
  threadIdSchema,
  timestampSchema,
  turnIdSchema,
  userIdSchema,
  workspacePathSchema,
} from "../ids";
import { agentChoiceSchema } from "../runtimes/runtimeStatus";
import { manifestSchema, pluginErrorLimit, proposalIdSchema } from "../plugins";
import { turnTriggerSchema } from "./turnTrigger";

const atField = { at: timestampSchema };
const turnFields = { turnId: turnIdSchema, at: timestampSchema };

export const chatTitleSchema = z.string().trim().min(1).max(200);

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
  optionId: itemIdSchema,
  name: z.string().min(1).max(200),
  kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]),
});

export const stopReasonSchema = z.enum([
  "end_turn",
  "max_tokens",
  "max_turn_requests",
  "refusal",
  "cancelled",
]);

const titleField = z.string().min(1).max(500);
const pathsField = z.array(workspacePathSchema).max(100);

const textDeltaBody = z.strictObject({
  type: z.literal("text.delta"),
  delta: z.string().min(1),
});
const stepStartedBody = z.strictObject({
  type: z.literal("step.started"),
  stepId: itemIdSchema,
  title: titleField,
  kind: stepKindSchema,
  paths: pathsField,
});
const stepUpdatedBody = z.strictObject({
  type: z.literal("step.updated"),
  stepId: itemIdSchema,
  title: titleField,
  paths: pathsField,
});
const stepFinishedBody = z.strictObject({
  type: z.literal("step.finished"),
  stepId: itemIdSchema,
  status: z.enum(["completed", "failed"]),
});
const sourceFoundBody = z.strictObject({
  type: z.literal("source.found"),
  url: z.url({ protocol: /^https?$/ }),
  title: z.string().min(1).max(500).optional(),
});
const permissionAskedBody = z.strictObject({
  type: z.literal("permission.asked"),
  requestId: itemIdSchema,
  title: titleField,
  stepId: itemIdSchema.nullable(),
  options: z.array(permissionOptionSchema).min(1).max(8),
});
const questionAskedBody = z.strictObject({
  type: z.literal("question.asked"),
  questionId: itemIdSchema,
  text: z.string().min(1).max(5000),
  choices: z.array(z.string().min(1).max(500)).max(20).optional(),
});
const pageShownBody = z.strictObject({
  type: z.literal("page.shown"),
  path: workspacePathSchema,
});

export const runtimeTurnEventSchema = z.discriminatedUnion("type", [
  textDeltaBody,
  stepStartedBody,
  stepUpdatedBody,
  stepFinishedBody,
  sourceFoundBody,
  permissionAskedBody,
  questionAskedBody,
  pageShownBody,
]);

export const threadPlaceSchema = z.strictObject({
  pageId: pageIdSchema,
  threadId: threadIdSchema,
});

export const savedChatEventSchemas = [
  z.strictObject({
    type: z.literal("chat.created"),
    ...atField,
    title: chatTitleSchema,
    owner: userIdSchema,
    agent: agentChoiceSchema,
    thread: threadPlaceSchema.optional(),
  }),
  z.strictObject({
    type: z.literal("chat.renamed"),
    ...atField,
    title: chatTitleSchema,
  }),
  z.strictObject({
    type: z.literal("chat.agentChosen"),
    ...atField,
    agent: agentChoiceSchema,
  }),
  z.strictObject({
    type: z.literal("turn.queued"),
    ...turnFields,
    startedBy: userIdSchema,
    agent: agentChoiceSchema,
    trigger: turnTriggerSchema,
  }),
  z.strictObject({ type: z.literal("turn.started"), ...turnFields }),
  z.strictObject({
    type: z.literal("session.started"),
    ...turnFields,
    runtimeId: runtimeIdSchema,
    agent: agentIdSchema,
    sessionId: z.string().min(1).max(500),
    resumed: z.boolean(),
  }),
  z.strictObject({
    type: z.literal("text"),
    ...turnFields,
    text: z.string().min(1),
  }),
  stepStartedBody.extend(turnFields),
  stepUpdatedBody.extend(turnFields),
  stepFinishedBody.extend(turnFields),
  z.strictObject({
    type: z.literal("edit.started"),
    ...turnFields,
    editId: itemIdSchema,
    path: workspacePathSchema,
    via: z.enum(["tool", "stream"]),
    stepId: itemIdSchema.nullable(),
  }),
  z.strictObject({
    type: z.literal("edit.applied"),
    ...turnFields,
    editId: itemIdSchema,
    path: workspacePathSchema,
    version: z.int().nonnegative().nullable(),
  }),
  z.strictObject({
    type: z.literal("edit.rejected"),
    ...turnFields,
    editId: itemIdSchema,
    path: workspacePathSchema,
    reason: z.string().min(1).max(2000),
  }),
  z.strictObject({
    type: z.literal("edit.empty"),
    ...turnFields,
    editId: itemIdSchema,
    path: workspacePathSchema,
  }),
  z.strictObject({
    type: z.literal("edit.moved"),
    ...turnFields,
    editId: itemIdSchema,
    text: z.string().min(1),
  }),
  permissionAskedBody.extend(turnFields),
  z.strictObject({
    type: z.literal("permission.answered"),
    ...turnFields,
    requestId: itemIdSchema,
    optionId: itemIdSchema,
    answeredBy: userIdSchema,
  }),
  questionAskedBody.extend(turnFields),
  z.strictObject({
    type: z.literal("question.answered"),
    ...turnFields,
    questionId: itemIdSchema,
    answer: z.string().max(20_000),
    answeredBy: userIdSchema,
  }),
  z.strictObject({
    type: z.literal("plugin.proposed"),
    ...turnFields,
    proposalId: proposalIdSchema,
    manifest: manifestSchema,
    replaces: z.string().min(1).nullable(),
  }),
  z.strictObject({
    type: z.literal("plugin.answered"),
    ...turnFields,
    proposalId: proposalIdSchema,
    outcome: z.enum(["installed", "dismissed", "failed"]),
    error: z.string().min(1).max(pluginErrorLimit).optional(),
  }),
  sourceFoundBody.extend(turnFields),
  pageShownBody.extend(turnFields),
  z.strictObject({
    type: z.literal("turn.finished"),
    ...turnFields,
    stopReason: stopReasonSchema,
  }),
  z.strictObject({
    type: z.literal("turn.failed"),
    ...turnFields,
    error: z.string().min(1).max(5000),
  }),
  z.strictObject({
    type: z.literal("turn.undone"),
    ...turnFields,
    editId: itemIdSchema.nullable(),
    undoneBy: userIdSchema,
  }),
] as const;

const writingFields = {
  ...turnFields,
  editId: itemIdSchema,
  path: workspacePathSchema,
  delta: z.string().min(1),
};

export const liveChatEventSchemas = [
  textDeltaBody.extend(turnFields),
  z.strictObject({ type: z.literal("edit.writing"), ...writingFields }),
  z.strictObject({ type: z.literal("artifact.writing"), ...writingFields }),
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
export type ThreadPlace = z.infer<typeof threadPlaceSchema>;
export type LiveChatEvent = z.infer<typeof liveChatEventSchema>;
export type ChatEvent = z.infer<typeof chatEventSchema>;
export type RuntimeTurnEvent = z.infer<typeof runtimeTurnEventSchema>;
export type StopReason = z.infer<typeof stopReasonSchema>;
export type StepKind = z.infer<typeof stepKindSchema>;
export type PermissionOption = z.infer<typeof permissionOptionSchema>;
