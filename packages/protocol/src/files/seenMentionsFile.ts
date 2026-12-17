import { z } from "zod";
import { pageIdSchema } from "../ids";

export const mentionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

export const seenMentionsFileSchema = z.record(
  pageIdSchema,
  z.record(mentionIdSchema, z.int().nonnegative()),
);

export type SeenMentionsFile = z.infer<typeof seenMentionsFileSchema>;
