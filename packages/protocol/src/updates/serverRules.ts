import { z } from "zod";

export const serverRulesSchema = z.strictObject({ remoteAgents: z.boolean() });

export const ownerRulesSchema = serverRulesSchema.nullable();

export type ServerRules = z.infer<typeof serverRulesSchema>;
