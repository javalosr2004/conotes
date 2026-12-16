import { z } from "zod";
import { chatIdSchema, itemIdSchema, turnIdSchema } from "../ids";
import { versionField } from "./envelope";

export const turnAddress = {
  ...versionField,
  chatId: chatIdSchema,
  turnId: turnIdSchema,
};

export const permissionAnswerMessageSchema = z.strictObject({
  ...turnAddress,
  type: z.literal("permission.answer"),
  requestId: itemIdSchema,
  optionId: itemIdSchema,
});

export const questionAnswerMessageSchema = z.strictObject({
  ...turnAddress,
  type: z.literal("question.answer"),
  questionId: itemIdSchema,
  answer: z.string().max(20_000),
});
