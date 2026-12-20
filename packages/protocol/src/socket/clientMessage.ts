import { storageRequestSchema } from "./storage";
import { z } from "zod";
import { pageIdSchema, workspaceIdSchema, workspacePathSchema } from "../ids";
import { stepJsonSchema } from "../files/logLine";
import { chatClientMessageSchemas } from "./chatMessages";
import { commentClientMessageSchemas } from "./commentMessages";
import { accessClientMessageSchemas } from "./accessMessages";
import { runtimeSettingsClientMessageSchemas } from "./runtimeSettingsMessages";
import { jobClientMessageSchemas } from "./jobMessages";
import { placeClientMessageSchemas } from "./placeMessages";
import { inboxClientMessageSchemas } from "./inboxMessages";
import { versionField } from "./envelope";
import { pageIconSchema } from "./treeEntry";
import { timeZoneSchema } from "../jobs/job";
import { mentionIdSchema } from "../files/seenMentionsFile";

const parentSchema = workspacePathSchema.nullable();
const titleSchema = z.string().trim().min(1).max(200);

const selectionSchema = z.strictObject({
  anchor: z.int().nonnegative(),
  head: z.int().nonnegative(),
});

const tabIdSchema = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (id) => id !== "conotes" && id !== "disk" && !id.startsWith("agent:"),
    "That tab id is reserved",
  );

export const clientMessageSchema = z.discriminatedUnion("type", [
  storageRequestSchema,
  z.strictObject({
    ...versionField,
    type: z.literal("workspace.join"),
    workspaceId: workspaceIdSchema,
    clientId: tabIdSchema,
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
    version: z.int().nonnegative(),
    selection: selectionSchema.nullable(),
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
    type: z.literal("page.fromTemplate"),
    pageId: pageIdSchema,
    template: workspacePathSchema,
    title: titleSchema.optional(),
    parent: parentSchema,
    timeZone: timeZoneSchema.nullable(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.saveAsTemplate"),
    pageId: pageIdSchema,
    path: workspacePathSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.rename"),
    path: workspacePathSchema,
    title: titleSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.setIcon"),
    path: workspacePathSchema,
    icon: pageIconSchema.nullable(),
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
  z.strictObject({
    ...versionField,
    type: z.literal("mention.send"),
    pageId: pageIdSchema,
    mentionId: mentionIdSchema,
    text: z.string().min(1).max(20000).optional(),
  }),
  ...chatClientMessageSchemas,
  ...commentClientMessageSchemas,
  ...runtimeSettingsClientMessageSchemas,
  ...accessClientMessageSchemas,
  ...jobClientMessageSchemas,
  ...placeClientMessageSchemas,
  ...inboxClientMessageSchemas,
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
