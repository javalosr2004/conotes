import { z } from "zod";
import { runtimeIdSchema } from "../ids";
import {
  runtimeChangeSchema,
  runtimeSummarySchema,
} from "../runtimes/runtimeStatus";
import { versionField } from "./envelope";

export const runtimeSettingsClientMessageSchemas = [
  z.strictObject({
    ...versionField,
    type: z.literal("runtime.configure"),
    runtimeId: runtimeIdSchema,
    change: runtimeChangeSchema,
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
] as const;
