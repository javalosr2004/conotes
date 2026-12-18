import { z } from "zod";
import { sha256Schema, workspaceIdSchema, workspacePathSchema } from "../ids";
import { personNameSchema, secretTokenSchema } from "../accounts/credentials";
import { joinedServerSettingsSchema } from "../runtimes/runtimeStatus";

export const connectionSchema = z.strictObject({
  server: z.url({ protocol: /^https?$/ }),
  runtimeId: z.uuid(),
  token: secretTokenSchema,
  workspaceId: workspaceIdSchema,
  workspaceName: z.string().min(1),
  owner: personNameSchema,
  publicKey: z.base64().min(16).max(1000),
  privateKey: z.base64().min(16).max(2000),
  folder: z.string().min(1).max(4096).optional(),
});

export const connectionsFileSchema = z.record(z.string(), connectionSchema);

export const leftServerSchema = z.strictObject({
  folder: z.string().min(1).max(4096),
  settings: joinedServerSettingsSchema.optional(),
});

export const leftServersFileSchema = z.record(z.uuid(), leftServerSchema);

export const mirrorStateFileSchema = z.strictObject({
  epoch: z.uuid().nullable().default(null),
  seq: z.int().nonnegative(),
  files: z.record(
    workspacePathSchema,
    z.strictObject({
      hash: sha256Schema,
      version: z.int().nonnegative().nullable(),
    }),
  ),
  listed: z.record(
    workspacePathSchema,
    z.strictObject({ size: z.int().nonnegative(), sha256: sha256Schema }),
  ),
});

export type Connection = z.infer<typeof connectionSchema>;
export type LeftServer = z.infer<typeof leftServerSchema>;
export type ConnectionsFile = z.infer<typeof connectionsFileSchema>;
export type MirrorStateFile = z.infer<typeof mirrorStateFileSchema>;
