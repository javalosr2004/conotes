import { z } from "zod";
import { timestampSchema, userIdSchema } from "../ids";

export const historyEntrySchema = z.strictObject({
  id: z.string().min(1),
  at: timestampSchema,
  by: userIdSchema,
  kind: z.enum(["snapshot", "turn"]),
});

export const historyIndexSchema = z.strictObject({
  entries: z.array(
    historyEntrySchema.extend({ version: z.int().nonnegative() }),
  ),
});

export type HistoryEntry = z.infer<typeof historyEntrySchema>;
export type HistoryIndex = z.infer<typeof historyIndexSchema>;
