import { z } from "zod";
import { itemIdSchema, pageIdSchema, workspacePathSchema } from "../ids";

const pageChangeSchema = z.strictObject({
  pageId: pageIdSchema,
  path: workspacePathSchema,
  before: z.string(),
  after: z.string(),
  tangled: z.boolean(),
});

const fileChangeSchema = z.strictObject({
  path: workspacePathSchema,
  before: z.string().nullable(),
  after: z.string(),
});

const changeSetSchema = z.strictObject({
  pages: z.array(pageChangeSchema),
  files: z.array(fileChangeSchema),
  tooLarge: z.array(workspacePathSchema).default([]),
});

export const turnChangesFileSchema = changeSetSchema.extend({
  edits: z.array(
    changeSetSchema.extend({
      editId: itemIdSchema,
      text: z.string().nullable(),
    }),
  ),
});

export type TurnChangesFile = z.infer<typeof turnChangesFileSchema>;
