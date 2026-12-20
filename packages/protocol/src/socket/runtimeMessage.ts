import { z } from "zod";
import { isPageTool } from "../tools/serverTools";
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
import { commentClientMessageSchemas } from "./commentMessages";
import {
  commentAnchorSchema,
  threadSchema,
  commentSchema,
} from "../files/threadsFile";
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
import { pluginUsesSchema } from "../plugins";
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
    localRequest: z.string().optional(),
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

const editAddress = { ...turnAddress, editId: itemIdSchema };
const fileBy = { by: writerSchema.optional() };
const mirrorField = { mirror: userIdSchema.optional() };

export const pageEditReceiptSchema = z.strictObject({
  label: z.uuid(),
  parts: z.array(z.tuple([z.string(), z.uuid(), z.string()])),
});
const label = { label: z.uuid(), token: z.uuid() };
const part = { part: z.uuid() };
const location = {
  ...part,
  path: workspacePathSchema,
  find: findSchema.optional(),
};
export const runtimeToServerMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...versionField,
    type: z.literal("pageEdit.send"),
    ...label,
    edit: z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("open"),
        name: z.string().min(1).max(200),
        agent: agentIdSchema.optional(),
      }),
      z.strictObject({
        kind: z.literal("post"),
        message: z.union([
          commentClientMessageSchemas[0].extend({ toAgent: z.null() }),
          commentClientMessageSchemas[1].extend({ toAgent: z.null() }),
        ]),
      }),
      z.strictObject({ kind: z.literal("list"), path: workspacePathSchema }),
      z.strictObject({ kind: z.literal("threads"), pageId: pageIdSchema }),
      z.strictObject({
        kind: z.literal("place"),
        pageId: pageIdSchema,
        mentionId: z.string().min(1).max(40),
        body: z.string().min(1).max(20000),
        person: z.boolean(),
      }),
      z.strictObject({ kind: z.literal("resolve"), threadId: threadIdSchema }),
      z.strictObject({
        kind: z.literal("reply"),
        threadId: threadIdSchema,
        body: commentSchema.shape.body,
      }),
      z.strictObject({
        kind: z.literal("anchor"),
        path: workspacePathSchema,
        find: findSchema,
        body: commentSchema.shape.body,
      }),
      z.strictObject({ kind: z.literal("target"), ...location }),
      z.strictObject({ kind: z.literal("draft"), ...location }),
      z.strictObject({
        kind: z.literal("start"),
        ...location,
        mode: z.enum(["replace", "after"]),
      }),
      z.strictObject({
        kind: z.literal("chunk"),
        ...part,
        delta: z.string().min(1),
      }),
      z.strictObject({ kind: z.literal("end"), ...part }),
      z.strictObject({ kind: z.literal("drop"), ...part }),
      z.strictObject({
        kind: z.literal("write"),
        ...part,
        path: workspacePathSchema,
        baseVersion: z.int().nonnegative().nullable(),
        before: z.string().nullable().optional(),
        baseSha256: sha256Schema.nullable().optional(),
        content: z.string(),
      }),
      z.strictObject({
        kind: z.literal("tool"),
        name: z.string().refine(isPageTool),
        input: z.record(z.string(), z.unknown()),
      }),
      z.strictObject({ kind: z.literal("close") }),
      z.strictObject({ kind: z.literal("undo"), part: z.uuid().nullable() }),
    ]),
  }),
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
    ...versionField,
    type: z.literal("file.opaque"),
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
    type: z.literal("tool.call"),
    requestId: itemIdSchema,
    name: z.string().min(1).max(64),
    input: z.record(z.string(), z.unknown()),
  }),
  ...placeRuntimeToServerSchemas,
]);

export const serverToRuntimeMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...versionField,
    type: z.literal("pageEdit.result"),
    ...label,
    location: z
      .strictObject({
        pageId: pageIdSchema,
        threadId: threadIdSchema,
        commentId: commentIdSchema,
      })
      .optional(),
    listing: z
      .strictObject({
        path: workspacePathSchema,
        threads: z.array(
          threadSchema.extend({
            comments: z.array(commentSchema.omit({ sentTo: true })),
          }),
        ),
      })
      .optional(),
    marks: z
      .array(
        z.strictObject({
          pageId: pageIdSchema,
          id: z.string().max(40),
          agent: z.string(),
        }),
      )
      .optional(),
    reply: z
      .strictObject({
        text: z.string().min(1).max(100_000),
        isError: z.boolean(),
      })
      .optional(),
    outcome: z.enum(["opened", "refused", "applied", "rejected"]),
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("turn.plugins"),
    plugins: z.array(pluginUsesSchema).max(100),
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("turn.postsReply"),
  }),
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
    type: z.literal("tool.result"),
    requestId: itemIdSchema,
    text: z.string().min(1).max(100_000),
    isError: z.boolean(),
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
