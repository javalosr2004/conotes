import { z } from "zod";
import { agentIdSchema, runtimeIdSchema } from "../ids";
import {
  agentCommandSchema,
  agentHandoffsSchema,
  defaultAgentHandoffs,
  joinedServerSettingsSchema,
  permissionDefaultSchema,
} from "../runtimes/runtimeStatus";

function withoutMembersUnlimited(value: unknown): unknown {
  return typeof value === "object" && value !== null
    ? Object.fromEntries(
        Object.entries(value).filter(([key]) => key !== "membersUnlimited"),
      )
    : value;
}

const agentHandoffsField = agentHandoffsSchema.default(defaultAgentHandoffs);

const settingsSchema = z.strictObject({
  id: runtimeIdSchema,
  name: z.string().trim().min(1).max(200),
  permissionDefault: permissionDefaultSchema,
  agentHandoffs: agentHandoffsField,
  servers: z
    .record(
      z.string(),
      joinedServerSettingsSchema.extend({
        mode: z.enum(["local", "remote"]).optional(),
        agentHandoffs: agentHandoffsField,
      }),
    )
    .default({}),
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

export const runtimeSettingsFileSchema = z.preprocess(
  withoutMembersUnlimited,
  settingsSchema,
);

export const runtimeKeyFileSchema = z.strictObject({
  publicKey: z.base64().min(16).max(1000),
  privateKey: z.base64().min(16).max(2000),
});

export type RuntimeKeyFile = z.infer<typeof runtimeKeyFileSchema>;
export type RuntimeSettingsFile = z.infer<typeof runtimeSettingsFileSchema>;
