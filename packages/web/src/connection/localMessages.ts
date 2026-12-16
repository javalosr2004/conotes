import { z } from "zod";
import {
  orderFileSchema,
  pageIdSchema,
  protocolVersion,
  timestampSchema,
  treeEntrySchema,
  userIdSchema,
  workspaceIdSchema,
  workspacePathSchema,
} from "@conotes/protocol";

const v = z.literal(protocolVersion);
const requestIdSchema = z.string().min(1).max(100);
const titleSchema = z.string().trim().min(1).max(200);

export const historyEntrySchema = z.strictObject({
  id: z.string().min(1),
  at: timestampSchema,
  by: userIdSchema,
  kind: z.enum(["snapshot", "turn"]),
});

export const trashItemSchema = z.strictObject({
  trashId: z.string().min(1),
  path: workspacePathSchema,
  title: z.string(),
  kind: treeEntrySchema.shape.kind,
  trashedAt: timestampSchema,
});

export const findResultSchema = z.strictObject({
  path: workspacePathSchema,
  pageId: pageIdSchema.nullable(),
  title: z.string(),
  excerpt: z.string(),
  matches: z.array(z.tuple([z.int().nonnegative(), z.int().nonnegative()])),
});

export const localClientMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    v,
    type: z.literal("page.create"),
    id: pageIdSchema,
    parentPath: workspacePathSchema.nullable(),
    title: titleSchema,
  }),
  z.strictObject({
    v,
    type: z.literal("page.identify"),
    path: workspacePathSchema,
  }),
  z.strictObject({
    v,
    type: z.literal("page.rename"),
    path: workspacePathSchema,
    title: titleSchema,
  }),
  z.strictObject({
    v,
    type: z.literal("page.move"),
    path: workspacePathSchema,
    parentPath: workspacePathSchema.nullable(),
    index: z.int().nonnegative(),
  }),
  z.strictObject({
    v,
    type: z.literal("page.trash"),
    path: workspacePathSchema,
  }),
  z.strictObject({ v, type: z.literal("trash.list") }),
  z.strictObject({
    v,
    type: z.literal("trash.restore"),
    trashId: z.string().min(1),
  }),
  z.strictObject({
    v,
    type: z.literal("favorite.set"),
    path: workspacePathSchema,
    favorite: z.boolean(),
  }),
  z.strictObject({
    v,
    type: z.literal("find.query"),
    requestId: requestIdSchema,
    text: z.string().max(500),
  }),
  z.strictObject({ v, type: z.literal("history.list"), pageId: pageIdSchema }),
  z.strictObject({
    v,
    type: z.literal("history.preview"),
    pageId: pageIdSchema,
    versionId: z.string().min(1),
  }),
  z.strictObject({
    v,
    type: z.literal("history.restore"),
    pageId: pageIdSchema,
    versionId: z.string().min(1),
  }),
]);

export const localServerMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    v,
    type: z.literal("workspaces.listed"),
    workspaces: z
      .array(z.strictObject({ id: workspaceIdSchema, name: z.string().min(1) }))
      .min(1),
  }),
  z.strictObject({
    v,
    type: z.literal("order.changed"),
    order: orderFileSchema,
  }),
  z.strictObject({
    v,
    type: z.literal("favorites.changed"),
    pageIds: z.array(pageIdSchema),
  }),
  z.strictObject({
    v,
    type: z.literal("trash.listed"),
    items: z.array(trashItemSchema),
  }),
  z.strictObject({
    v,
    type: z.literal("find.results"),
    requestId: requestIdSchema,
    results: z.array(findResultSchema),
  }),
  z.strictObject({
    v,
    type: z.literal("history.listed"),
    pageId: pageIdSchema,
    entries: z.array(historyEntrySchema),
  }),
  z.strictObject({
    v,
    type: z.literal("history.previewed"),
    pageId: pageIdSchema,
    versionId: z.string().min(1),
    doc: z.looseObject({ type: z.literal("doc") }),
  }),
]);

export type LocalClientMessage = z.infer<typeof localClientMessageSchema>;
export type LocalServerMessage = z.infer<typeof localServerMessageSchema>;
export type HistoryEntry = z.infer<typeof historyEntrySchema>;
export type TrashItem = z.infer<typeof trashItemSchema>;
export type FindResult = z.infer<typeof findResultSchema>;
