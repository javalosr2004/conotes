import { z } from "zod";
import { timestampSchema, workspaceIdSchema } from "../ids";
import { absolutePathSchema } from "../home/folders";

export const workspacesFileSchema = z.strictObject({
  workspaces: z.array(
    z.strictObject({
      id: workspaceIdSchema,
      name: z.string().min(1).max(200),
      folder: absolutePathSchema,
      openedAt: timestampSchema,
    }),
  ),
});

export type WorkspacesFile = z.infer<typeof workspacesFileSchema>;
