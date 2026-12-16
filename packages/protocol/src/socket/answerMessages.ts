import { z } from "zod";
import { chatIdSchema } from "../ids";
import { versionField } from "./envelope";

export const permissionAnswerMessageSchema = z.strictObject({
  ...versionField,
  type: z.literal("permission.answer"),
  chatId: chatIdSchema,
  requestId: z.string().min(1),
  optionId: z.string().min(1).nullable(),
});

export const questionAnswerMessageSchema = z.strictObject({
  ...versionField,
  type: z.literal("question.answer"),
  chatId: chatIdSchema,
  questionId: z.string().min(1),
  answer: z.string(),
});
