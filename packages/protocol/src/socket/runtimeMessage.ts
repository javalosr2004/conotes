import { z } from "zod";
import {
  agentIdSchema,
  chatIdSchema,
  commentIdSchema,
  itemIdSchema,
  pageIdSchema,
  runtimeIdSchema,
  sha256Schema,
  threadIdSchema,
  turnIdSchema,
  userIdSchema,
  workspacePathSchema,
} from "../ids";
import { runtimeTurnEventSchema, stopReasonSchema } from "../chat/chatEvent";
import { commentAnchorSchema } from "../files/threadsFile";
import {
  agentChoiceSchema,
  runtimeChangeSchema,
  runtimeStatusSchema,
} from "../runtimes/runtimeStatus";
import { publicKeySchema } from "../runtimes/pairing";
import { sealedSchema, signInMethodIdSchema } from "../runtimes/signIn";
import { roleSchema } from "../accounts/credentials";
import {
  jobNameSchema,
  jobPromptSchema,
  webhookPayloadLimit,
} from "../jobs/job";
import {
  permissionAnswerMessageSchema,
  questionAnswerMessageSchema,
  turnAddress,
} from "./answerMessages";
import { versionField } from "./envelope";
import {
  folderRuntimeToServerSchemas,
  folderServerToRuntimeSchemas,
} from "./folderMessages";
import {
  placeRuntimeToServerSchemas,
  placeServerToRuntimeSchemas,
} from "./placeMessages";

export const mirrorFileLimit = 20 * 1024 * 1024;

const seqSchema = z.int().nonnegative();
const epochSchema = z.uuid();
const sessionIdSchema = z.string().min(1).max(500);
const errorTextSchema = z.string().min(1).max(5000);
const findSchema = z.string().min(1).max(100_000);
const bodySchema = z.string().trim().min(1).max(20_000);

export const writerSchema = z.strictObject({
  chatId: chatIdSchema,
  turnId: turnIdSchema,
  editId: itemIdSchema.nullable(),
});

const jobInput = { job: jobNameSchema, prompt: jobPromptSchema };

const pageRefSchema = z.strictObject({
  pageId: pageIdSchema,
  path: workspacePathSchema,
});

export const turnInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("message"),
    text: z.string().min(1).max(100_000),
    page: pageRefSchema.nullable(),
    selection: commentAnchorSchema.nullable(),
  }),
  z.strictObject({
    kind: z.literal("comment"),
    page: pageRefSchema,
    threadId: threadIdSchema,
    commentId: commentIdSchema,
    anchor: commentAnchorSchema,
    comments: z
      .array(
        z.strictObject({
          name: z.string().min(1).max(200),
          agent: z.boolean(),
          body: z.string().min(1).max(20_000),
        }),
      )
      .min(1),
  }),
  z.strictObject({
    kind: z.literal("job"),
    ...jobInput,
    scheduled: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("webhook"),
    ...jobInput,
    payload: z.string().max(webhookPayloadLimit),
  }),
]);

export const commentActionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("reply"),
    threadId: threadIdSchema,
    body: bodySchema,
  }),
  z.strictObject({
    kind: z.literal("open"),
    path: workspacePathSchema,
    find: findSchema,
    body: bodySchema,
  }),
  z.strictObject({
    kind: z.literal("resolve"),
    threadId: threadIdSchema,
  }),
]);

const editAddress = { ...turnAddress, editId: itemIdSchema };
const fileBy = { by: writerSchema.optional() };
const mirrorField = { mirror: userIdSchema.optional() };

export const runtimeToServerMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...versionField,
    type: z.literal("runtime.hello"),
    runtimeId: runtimeIdSchema,
    publicKey: publicKeySchema,
    status: runtimeStatusSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("runtime.status"),
    status: runtimeStatusSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("mirror.since"),
    seq: seqSchema,
    epoch: epochSchema.nullable(),
    ...mirrorField,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.changed"),
    path: workspacePathSchema,
    baseVersion: z.int().nonnegative().nullable(),
    content: z.string(),
    before: z.string().nullable().optional(),
    baseSha256: sha256Schema.nullable().optional(),
    ...fileBy,
    ...mirrorField,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.moved"),
    from: workspacePathSchema,
    to: workspacePathSchema,
    ...fileBy,
    ...mirrorField,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.removed"),
    path: workspacePathSchema,
    ...fileBy,
    ...mirrorField,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("state.changed"),
    path: workspacePathSchema,
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("session.ready"),
    sessionId: sessionIdSchema,
    resumed: z.boolean(),
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("turn.event"),
    event: runtimeTurnEventSchema,
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("turn.ended"),
    result: z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("finished"),
        stopReason: stopReasonSchema,
      }),
      z.strictObject({ kind: z.literal("failed"), error: errorTextSchema }),
    ]),
  }),
  z.strictObject({
    ...editAddress,
    type: z.literal("edit.target"),
    stepId: itemIdSchema,
    path: workspacePathSchema,
    find: findSchema.optional(),
  }),
  z.strictObject({
    ...editAddress,
    type: z.literal("edit.start"),
    path: workspacePathSchema,
    find: findSchema.optional(),
    mode: z.enum(["replace", "after"]),
  }),
  z.strictObject({
    ...editAddress,
    type: z.literal("edit.chunk"),
    delta: z.string().min(1),
  }),
  z.strictObject({
    ...editAddress,
    type: z.literal("edit.end"),
    closedBy: z.enum(["edit_end", "tool", "edit_start", "turn_end"]),
  }),
  z.strictObject({
    ...editAddress,
    type: z.literal("edit.draft"),
    path: workspacePathSchema,
    find: findSchema.optional(),
  }),
  z.strictObject({ ...editAddress, type: z.literal("edit.dropped") }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("comment.act"),
    requestId: itemIdSchema,
    action: commentActionSchema,
  }),
  ...folderRuntimeToServerSchemas,
  ...placeRuntimeToServerSchemas,
]);

export const serverToRuntimeMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...turnAddress,
    type: z.literal("turn.start"),
    agent: agentChoiceSchema,
    startedBy: z.strictObject({
      userId: userIdSchema,
      name: z.string().min(1).max(200),
    }),
    role: roleSchema,
    input: turnInputSchema,
    resume: z.strictObject({ sessionId: sessionIdSchema }).nullable(),
    pages: z.array(pageIdSchema).max(256).optional(),
    ...mirrorField,
  }),
  z.strictObject({ ...turnAddress, type: z.literal("turn.cancel") }),
  z.strictObject({
    ...versionField,
    type: z.literal("chat.deleted"),
    chatId: chatIdSchema,
  }),
  permissionAnswerMessageSchema,
  questionAnswerMessageSchema,
  z.strictObject({ ...editAddress, type: z.literal("edit.opened") }),
  z.strictObject({
    ...editAddress,
    type: z.literal("edit.refused"),
    error: errorTextSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.result"),
    path: workspacePathSchema,
    by: writerSchema,
    result: z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("applied"),
        version: z.int().nonnegative().nullable(),
      }),
      z.strictObject({ kind: z.literal("rejected"), reason: errorTextSchema }),
    ]),
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("comment.acted"),
    requestId: itemIdSchema,
    result: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("done"), threadId: threadIdSchema }),
      z.strictObject({ kind: z.literal("refused"), error: errorTextSchema }),
    ]),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("runtime.configure"),
    change: runtimeChangeSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.update"),
    seq: seqSchema,
    path: workspacePathSchema,
    content: z.string().nullable(),
    version: z.int().nonnegative().nullable(),
    ...mirrorField,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("file.listed"),
    seq: seqSchema,
    path: workspacePathSchema,
    size: z.int().nonnegative(),
    sha256: sha256Schema,
    ...mirrorField,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("mirror.caughtUp"),
    seq: seqSchema,
    epoch: epochSchema,
    paths: z.array(workspacePathSchema),
    ...mirrorField,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("mirror.drop"),
    mirror: userIdSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("agent.signIn"),
    agent: agentIdSchema,
    methodId: signInMethodIdSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("agent.signInSecret"),
    agent: agentIdSchema,
    requestId: z.uuid(),
    sealed: sealedSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("agent.signInCancel"),
    agent: agentIdSchema,
  }),
  ...folderServerToRuntimeSchemas,
  ...placeServerToRuntimeSchemas,
]);

export type RuntimeToServerMessage = z.infer<
  typeof runtimeToServerMessageSchema
>;
export type ServerToRuntimeMessage = z.infer<
  typeof serverToRuntimeMessageSchema
>;
export type TurnInput = z.infer<typeof turnInputSchema>;
export type Writer = z.infer<typeof writerSchema>;
export type CommentAction = z.infer<typeof commentActionSchema>;
