import { z } from "zod";
import { publicKeySchema } from "./pairing";

const textSchema = z.string().trim().min(1).max(2000);
const linkSchema = z.url({ protocol: /^https$/ }).max(4096);
const fieldNameSchema = z.string().min(1).max(100);

export const signInMethodIdSchema = z.string().min(1).max(200);

export const sealedSchema = z.strictObject({
  key: publicKeySchema,
  iv: z.base64().length(16),
  data: z.base64().min(1).max(20_000),
});

export const signInFieldSchema = z.strictObject({
  name: fieldNameSchema,
  title: z.string().trim().min(1).max(200),
  description: textSchema.optional(),
});

export const signInStepSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("working") }),
  z.strictObject({
    kind: z.literal("open"),
    url: linkSchema,
    message: textSchema,
  }),
  z.strictObject({
    kind: z.literal("enter"),
    requestId: z.uuid(),
    message: textSchema,
    fields: z
      .array(signInFieldSchema)
      .min(1)
      .max(8)
      .refine(
        (fields) =>
          new Set(fields.map((field) => field.name)).size === fields.length,
        "each field is asked once",
      ),
    url: linkSchema.optional(),
  }),
  z.strictObject({ kind: z.literal("done") }),
  z.strictObject({ kind: z.literal("failed"), error: textSchema }),
]);

export const signInSchema = z.strictObject({
  methodId: signInMethodIdSchema,
  step: signInStepSchema,
});

export const signInValuesSchema = z
  .record(fieldNameSchema, z.string().max(10_000))
  .refine((values) => Object.keys(values).length <= 8, "at most eight fields");

export type Sealed = z.infer<typeof sealedSchema>;
export type SignInField = z.infer<typeof signInFieldSchema>;
export type SignInStep = z.infer<typeof signInStepSchema>;
export type SignIn = z.infer<typeof signInSchema>;
export type SignInValues = z.infer<typeof signInValuesSchema>;
