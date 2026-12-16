import { z } from "zod";
import { turnIdSchema, userIdSchema } from "../ids";

export const stepJsonSchema = z.looseObject({
  stepType: z.string().min(1),
});

export const logLineSchema = z.strictObject({
  version: z.int().nonnegative(),
  clientId: z.string().min(1),
  userId: userIdSchema,
  turnId: turnIdSchema.optional(),
  steps: z.array(stepJsonSchema).min(1),
});

export type StepJson = z.infer<typeof stepJsonSchema>;
export type LogLine = z.infer<typeof logLineSchema>;
