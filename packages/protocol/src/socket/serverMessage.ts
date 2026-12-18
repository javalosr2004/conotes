import { storageResultSchema } from "./storage";
import { z } from "zod";
import {
  itemIdSchema,
  pageIdSchema,
  turnIdSchema,
  workspaceIdSchema,
  workspacePathSchema,
} from "../ids";
import { stepJsonSchema } from "../files/logLine";
import { historyEntrySchema } from "../files/historyIndex";
import { trashItemSchema } from "../files/trashItem";
import { favoritesFileSchema } from "../files/favoritesFile";
import { treeEntrySchema } from "./treeEntry";
import { chatServerMessageSchemas } from "./chatMessages";
import { commentServerMessageSchemas } from "./commentMessages";
import { accessServerMessageSchemas } from "./accessMessages";
import { previewServerMessageSchemas } from "./previewMessages";
import { runtimeSettingsServerMessageSchemas } from "./runtimeSettingsMessages";
import { jobServerMessageSchemas } from "./jobMessages";
import { placeServerMessageSchemas } from "./placeMessages";
import { inboxServerMessageSchemas } from "./inboxMessages";
import { versionField } from "./envelope";

const peerSchema = z.strictObject({
  clientId: z.string().min(1),
  name: z.string().min(1),
  color: z.string().regex(/^#[0-9a-f]{6}$/),
  agent: z.boolean(),
  turnId: turnIdSchema.optional(),
  selection: z
    .strictObject({
      anchor: z.int().nonnegative(),
      head: z.int().nonnegative(),
    })
    .nullable(),
});

export const treeChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("upserted"), entry: treeEntrySchema }),
  z.strictObject({ kind: z.literal("removed"), path: workspacePathSchema }),
  z.strictObject({
    kind: z.literal("ordered"),
    folder: z.union([z.literal(""), workspacePathSchema]),
    names: z.array(z.string().min(1)),
  }),
]);

const rangeSchema = z.strictObject({
  from: z.int().nonnegative(),
  to: z.int().nonnegative(),
});

const docSchema = z.looseObject({ type: z.literal("doc") });

export const serverMessageSchema = z.discriminatedUnion("type", [
  storageResultSchema,
  z.strictObject({
    ...versionField,
    type: z.literal("plugins.changed"),
    scope: z.enum(["list", "mine", "shared"]),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("workspaces.listed"),
    workspaces: z.array(
      z.strictObject({
        id: workspaceIdSchema,
        name: z.string().min(1),
        private: z.boolean(),
        filesRoot: z
          .string()
          .max(200)
          .regex(/^\/files\/[\w-]+\/([\w-]+\/)?$/),
      }),
    ),
  }),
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
    doc: docSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.steps"),
    pageId: pageIdSchema,
    version: z.int().nonnegative(),
    clientId: z.string().min(1),
    steps: z.array(stepJsonSchema).min(1),
    turnId: turnIdSchema.optional(),
    editId: itemIdSchema.optional(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("history.added"),
    pageId: pageIdSchema,
    entry: historyEntrySchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("history.listed"),
    pageId: pageIdSchema,
    entries: z.array(historyEntrySchema),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("history.version"),
    pageId: pageIdSchema,
    entryId: z.string().min(1),
    doc: docSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.conflicts"),
    pageId: pageIdSchema,
    version: z.int().nonnegative(),
    conflicts: z.array(
      z.strictObject({ ours: rangeSchema, theirs: rangeSchema }),
    ),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("favorites.changed"),
    pageIds: favoritesFileSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("trash.listed"),
    items: z.array(trashItemSchema.extend({ id: z.uuid() })),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("search.results"),
    query: z.string(),
    results: z.array(
      z.strictObject({
        path: workspacePathSchema,
        pageId: pageIdSchema,
        title: z.string(),
        snippet: z.string(),
      }),
    ),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("error"),
    code: z.enum([
      "bad-message",
      "forbidden",
      "not-found",
      "not-subscribed",
      "too-large",
      "unsupported-version",
      "server-error",
    ]),
    message: z.string().min(1),
    request: z.string().min(1).optional(),
    pageId: pageIdSchema.optional(),
    id: z.string().min(1).max(200).optional(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.gone"),
    pageId: pageIdSchema,
    title: z.string(),
    reason: z.enum(["trashed", "deleted", "unshared"]),
    keptInTrash: z.boolean(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("page.links"),
    pageId: pageIdSchema,
    links: z.array(
      z.strictObject({ pageId: pageIdSchema, snippet: z.string().max(400) }),
    ),
  }),
  ...chatServerMessageSchemas,
  ...commentServerMessageSchemas,
  ...previewServerMessageSchemas,
  ...runtimeSettingsServerMessageSchemas,
  ...accessServerMessageSchemas,
  ...jobServerMessageSchemas,
  ...placeServerMessageSchemas,
  ...inboxServerMessageSchemas,
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;
