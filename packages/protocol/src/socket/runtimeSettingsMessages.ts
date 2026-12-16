import { z } from "zod";
import { agentIdSchema, itemIdSchema, runtimeIdSchema } from "../ids";
import {
  runtimeChangeSchema,
  runtimeSummarySchema,
} from "../runtimes/runtimeStatus";
import {
  publicKeySchema,
  sealedSchema,
  signInStepSchema,
} from "../runtimes/pairing";
import { versionField } from "./envelope";

const runtimeAddress = { ...versionField, runtimeId: runtimeIdSchema };
const agentAddress = { ...runtimeAddress, agent: agentIdSchema };

export const runtimeSettingsClientMessageSchemas = [
  z.strictObject({
    ...runtimeAddress,
    type: z.literal("runtime.configure"),
    change: runtimeChangeSchema,
  }),
  z.strictObject({
    ...runtimeAddress,
    type: z.literal("runtime.share"),
    shared: z.boolean(),
  }),
  z.strictObject({ ...runtimeAddress, type: z.literal("runtime.forget") }),
  z.strictObject({
    ...agentAddress,
    type: z.literal("agent.signIn"),
    methodId: itemIdSchema,
  }),
  z.strictObject({
    ...agentAddress,
    type: z.literal("agent.signInSecret"),
    sealed: sealedSchema,
  }),
] as const;

export const runtimeSettingsServerMessageSchemas = [
  z.strictObject({
    ...versionField,
    type: z.literal("runtimes.listed"),
    runtimes: z.array(runtimeSummarySchema),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("runtime.changed"),
    runtime: runtimeSummarySchema,
  }),
  z.strictObject({
    ...agentAddress,
    type: z.literal("agent.signInStep"),
    publicKey: publicKeySchema,
    step: signInStepSchema,
  }),
] as const;
