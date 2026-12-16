import { z } from "zod";
import { pageIdSchema, sha256Schema } from "../ids";

export const writtenEntrySchema = z.strictObject({
  hash: sha256Schema,
  version: z.int().nonnegative(),
});

export const writtenFileSchema = z.record(pageIdSchema, writtenEntrySchema);

export type WrittenFile = z.infer<typeof writtenFileSchema>;
