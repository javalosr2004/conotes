import { z } from "zod";
import { agentIdSchema, runtimeIdSchema } from "../ids";
import {
  runtimeChangeSchema,
  runtimeSummarySchema,
} from "../runtimes/runtimeStatus";
import { sealedSchema, signInMethodIdSchema } from "../runtimes/signIn";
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
    methodId: signInMethodIdSchema,
  }),
  z.strictObject({
    ...agentAddress,
    type: z.literal("agent.signInSecret"),
    requestId: z.uuid(),
    sealed: sealedSchema,
  }),
  z.strictObject({ ...agentAddress, type: z.literal("agent.signInCancel") }),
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
] as const;
