import { z } from "zod";
import {
  agentIdSchema,
  chatIdSchema,
  pageIdSchema,
  runtimeIdSchema,
  timestampSchema,
  userIdSchema,
  workspaceIdSchema,
  workspacePathSchema,
} from "../ids";
import { chatEventSchema } from "../chat/chatEvent";
import { stepJsonSchema } from "../files/logLine";
import { threadSchema } from "../files/threadsFile";
import { treeEntrySchema } from "./treeEntry";
import { versionField } from "./envelope";

const peerSchema = z.strictObject({
  clientId: z.string().min(1),
  name: z.string().min(1),
  color: z.string().regex(/^#[0-9a-f]{6}$/),
  agent: z.boolean(),
  selection: z
    .strictObject({
      anchor: z.int().nonnegative(),
      head: z.int().nonnegative(),
    })
    .nullable(),
});

export const agentStateSchema = z.enum([
  "ready",
  "needs-sign-in",
  "off",
  "not-installed",
]);

export const runtimeSummarySchema = z.strictObject({
  id: runtimeIdSchema,
  name: z.string().min(1),
  owner: userIdSchema,
  online: z.boolean(),
  agents: z.array(
    z.strictObject({ id: agentIdSchema, state: agentStateSchema }),
  ),
});

export const treeChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("upserted"), entry: treeEntrySchema }),
  z.strictObject({ kind: z.literal("removed"), path: workspacePathSchema }),
]);

export const serverMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...versionField,
    type: z.literal("workspace.joined"),
    workspaceId: workspaceIdSchema,
    name: z.string().min(1),
    seq: z.int().nonnegative(),
    tree: z.array(treeEntrySchema),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("tree.changed"),
    seq: z.int().nonnegative(),
    changes: z.array(treeChangeSchema).min(1),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("presence.changed"),
    pageId: pageIdSchema,
    peers: z.array(peerSchema),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.snapshot"),
    pageId: pageIdSchema,
    version: z.int().nonnegative(),
    doc: z.looseObject({ type: z.literal("doc") }),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.steps"),
    pageId: pageIdSchema,
    version: z.int().nonnegative(),
    steps: z.array(stepJsonSchema).min(1),
    clientIds: z.array(z.string().min(1)).min(1),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("chat.event"),
    chatId: chatIdSchema,
    event: chatEventSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("threads.changed"),
    pageId: pageIdSchema,
    threads: z.array(threadSchema),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("runtime.changed"),
    runtime: runtimeSummarySchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("history.added"),
    pageId: pageIdSchema,
    entry: z.strictObject({
      id: z.string().min(1),
      at: timestampSchema,
      by: userIdSchema,
      kind: z.enum(["snapshot", "turn"]),
    }),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("error"),
    code: z.enum([
      "bad-message",
      "forbidden",
      "not-found",
      "too-large",
      "unsupported-version",
    ]),
    message: z.string().min(1),
  }),
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;
export type RuntimeSummary = z.infer<typeof runtimeSummarySchema>;
