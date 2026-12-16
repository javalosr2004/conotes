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

export type RuntimeSettingsFile = z.infer<typeof runtimeSettingsFileSchema>;
