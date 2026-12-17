import { z } from "zod";
import { agentIdSchema, runtimeIdSchema } from "../ids";
import {
  agentCommandSchema,
  permissionDefaultSchema,
} from "../runtimes/runtimeStatus";

export const runtimeSettingsFileSchema = z.strictObject({
  id: runtimeIdSchema,
  name: z.string().trim().min(1).max(200),
  permissionDefault: permissionDefaultSchema,
  membersUnlimited: z.boolean().default(false),
  maxTurns: z.int().positive().max(64),
  disabled: z.array(agentIdSchema),
  custom: z.array(
    z.strictObject({
      id: agentIdSchema,
      name: z.string().trim().min(1).max(200),
      command: agentCommandSchema,
    }),
  ),
});

export const runtimeKeyFileSchema = z.strictObject({
  publicKey: z.base64().min(16).max(1000),
  privateKey: z.base64().min(16).max(2000),
});

export type RuntimeKeyFile = z.infer<typeof runtimeKeyFileSchema>;
export type RuntimeSettingsFile = z.infer<typeof runtimeSettingsFileSchema>;
