import { z } from "zod";
import {
  chatIdSchema,
  timestampSchema,
  turnIdSchema,
  userIdSchema,
} from "../ids";

export const historyEntrySchema = z.strictObject({
  id: z.string().min(1),
  at: timestampSchema,
  by: userIdSchema,
  kind: z.enum(["snapshot", "turn"]),
  turn: z
    .strictObject({ chatId: chatIdSchema, turnId: turnIdSchema })
    .optional(),
});

export const historyIndexSchema = z.strictObject({
  entries: z.array(
    historyEntrySchema.extend({ version: z.int().nonnegative() }),
  ),
});

export type HistoryEntry = z.infer<typeof historyEntrySchema>;
export type HistoryIndex = z.infer<typeof historyIndexSchema>;
