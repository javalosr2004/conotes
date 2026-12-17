import { z } from "zod";
import { chatIdSchema, timestampSchema, userIdSchema } from "../ids";
import { agentChoiceSchema } from "../runtimes/runtimeStatus";
import { chatTitleSchema, threadPlaceSchema } from "./chatEvent";

export const chatStatusSchema = z.enum(["idle", "queued", "running", "asking"]);

export const chatSummarySchema = z.strictObject({
  id: chatIdSchema,
  title: chatTitleSchema,
  owner: userIdSchema,
  agent: agentChoiceSchema,
  status: chatStatusSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  thread: threadPlaceSchema.optional(),
});

export type ChatStatus = z.infer<typeof chatStatusSchema>;
export type ChatSummary = z.infer<typeof chatSummarySchema>;
