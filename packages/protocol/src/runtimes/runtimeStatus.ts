import { z } from "zod";
import { agentIdSchema, runtimeIdSchema, userIdSchema } from "../ids";
import { publicKeySchema } from "./pairing";
import { signInSchema } from "./signIn";

const nameSchema = z.string().trim().min(1).max(200);
const configValueSchema = z.string().min(1).max(200);

export const agentStateSchema = z.enum([
  "ready",
  "needs-sign-in",
  "off",
  "not-installed",
  "installing",
  "failed",
]);

export const permissionDefaultSchema = z.enum([
  "ask",
  "allow-workspace-changes",
  "allow-all",
]);

export const defaultAgentHandoffs = 10;

export const agentHandoffsSchema = z.int().min(0).max(50);

export const joinedServerSettingsSchema = z.strictObject({
  permissionDefault: permissionDefaultSchema,
  agentHandoffs: agentHandoffsSchema,
  membersUnlimited: z.boolean(),
  shared: z.boolean(),
});

export const configChoiceSchema = z.strictObject({
  id: configValueSchema,
  name: nameSchema,
  description: z.string().max(1000).optional(),
});

export const agentSlashCommandSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(500),
  hint: z.string().max(200).optional(),
});

export const agentStatusSchema = z.strictObject({
  id: agentIdSchema,
  name: nameSchema,
  state: agentStateSchema,
  message: z.string().min(1).max(2000).optional(),
  installable: z.boolean(),
  custom: z.boolean(),
  models: z.array(configChoiceSchema),
  defaultModel: configValueSchema.optional(),
  efforts: z.array(configChoiceSchema),
  defaultEffort: configValueSchema.optional(),
  install: z
    .strictObject({
      command: z.string().min(1).max(500),
      page: z.url({ protocol: /^https$/ }).max(500),
    })
    .optional(),
  signInCommand: z.string().min(1).max(500).optional(),
  signInMethods: z.array(configChoiceSchema).optional(),
  signIn: signInSchema.optional(),
  extraFolders: z.boolean().optional(),
  commands: z.array(agentSlashCommandSchema).max(200).optional(),
});

export const runtimeStatusSchema = z.strictObject({
  name: nameSchema,
  local: z.boolean(),
  folder: z.string().min(1).max(4096),
  permissionDefault: permissionDefaultSchema,
  agentHandoffs: agentHandoffsSchema.default(defaultAgentHandoffs),
  membersUnlimited: z.boolean(),
  shared: z.boolean(),
  localApp: z
    .url({ protocol: /^http$/ })
    .max(200)
    .optional(),
  maxTurns: z.int().positive().max(64),
  agents: z
    .array(agentStatusSchema)
    .refine(
      (agents) =>
        new Set(agents.map((agent) => agent.id)).size === agents.length,
      "each agent is listed once",
    ),
});

export const runtimeSummarySchema = runtimeStatusSchema.extend({
  id: runtimeIdSchema,
  owner: userIdSchema,
  online: z.boolean(),
  working: z.int().nonnegative(),
  publicKey: publicKeySchema,
  onlyHere: z.literal(true).optional(),
});

export const agentChoiceSchema = z.strictObject({
  runtimeId: runtimeIdSchema,
  agent: agentIdSchema,
  model: configValueSchema.optional(),
  effort: configValueSchema.optional(),
});

export const agentCommandSchema = z.array(z.string().min(1).max(4096)).min(1);

export const runtimeChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("agent.enable"),
    agent: agentIdSchema,
    enabled: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("agent.install"), agent: agentIdSchema }),
  z.strictObject({
    kind: z.literal("agent.add"),
    agent: agentIdSchema,
    name: nameSchema,
    command: agentCommandSchema,
  }),
  z.strictObject({ kind: z.literal("agent.remove"), agent: agentIdSchema }),
  z.strictObject({
    kind: z.literal("permissions"),
    permissionDefault: permissionDefaultSchema,
  }),
  z.strictObject({
    kind: z.literal("handoffs"),
    agentHandoffs: agentHandoffsSchema,
  }),
  z.strictObject({ kind: z.literal("members"), unlimited: z.boolean() }),
  z.strictObject({ kind: z.literal("agents.check") }),
  z.strictObject({ kind: z.literal("agent.options"), agent: agentIdSchema }),
]);

export const changesFromServer: readonly z.infer<
  typeof runtimeChangeSchema
>["kind"][] = [
  "agent.install",
  "agent.enable",
  "agent.options",
  "agents.check",
];

export type AgentState = z.infer<typeof agentStateSchema>;
export type PermissionDefault = z.infer<typeof permissionDefaultSchema>;
export type AgentStatus = z.infer<typeof agentStatusSchema>;
export type AgentSlashCommand = z.infer<typeof agentSlashCommandSchema>;
export type RuntimeStatus = z.infer<typeof runtimeStatusSchema>;
export type RuntimeSummary = z.infer<typeof runtimeSummarySchema>;
export type AgentChoice = z.infer<typeof agentChoiceSchema>;
export type RuntimeChange = z.infer<typeof runtimeChangeSchema>;
export type JoinedServerSettings = z.infer<typeof joinedServerSettingsSchema>;
