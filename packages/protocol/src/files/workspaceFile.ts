import { z } from "zod";
import { workspaceIdSchema } from "../ids";
import { workspaceFormatVersion } from "../version";

export const workspaceFileSchema = z.strictObject({
  id: workspaceIdSchema,
  name: z.string().trim().min(1).max(200),
  formatVersion: z.literal(workspaceFormatVersion),
});

export type WorkspaceFile = z.infer<typeof workspaceFileSchema>;
