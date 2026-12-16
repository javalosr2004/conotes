import { z } from "zod";
import { timestampSchema, workspacePathSchema } from "../ids";

export const trashItemSchema = z.strictObject({
  path: workspacePathSchema,
  title: z.string(),
  at: timestampSchema,
});

export type TrashItem = z.infer<typeof trashItemSchema>;
