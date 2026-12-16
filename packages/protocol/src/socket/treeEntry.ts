import { z } from "zod";
import { pageIdSchema, workspacePathSchema } from "../ids";

export const treeEntrySchema = z.strictObject({
  path: workspacePathSchema,
  id: pageIdSchema.nullable(),
  title: z.string(),
  kind: z.enum(["page", "artifact", "file"]),
  icon: z.string().min(1).max(16).optional(),
});

export type TreeEntry = z.infer<typeof treeEntrySchema>;
