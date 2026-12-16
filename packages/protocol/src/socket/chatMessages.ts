import { z } from "zod";
import { chatIdSchema, itemIdSchema, workspacePathSchema } from "../ids";
import { chatEventSchema, chatTitleSchema } from "../chat/chatEvent";
import { chatSummarySchema } from "../chat/chatSummary";
import { chatContextSchema, messageTextSchema } from "../chat/turnTrigger";
import { agentChoiceSchema } from "../runtimes/runtimeStatus";
import {
  permissionAnswerMessageSchema,
  questionAnswerMessageSchema,
  turnAddress,
} from "./answerMessages";
import { versionField } from "./envelope";

const chatAddress = { ...versionField, chatId: chatIdSchema };

export const chatClientMessageSchemas = [
  z.strictObject({
    ...chatAddress,
    type: z.literal("chat.create"),
    agent: agentChoiceSchema,
    title: chatTitleSchema.optional(),
  }),
  z.strictObject({ ...chatAddress, type: z.literal("chat.open") }),
  z.strictObject({ ...chatAddress, type: z.literal("chat.close") }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("chat.send"),
    text: messageTextSchema,
    context: chatContextSchema.nullable(),
  }),
  z.strictObject({ ...turnAddress, type: z.literal("chat.cancel") }),
  z.strictObject({
    ...chatAddress,
    type: z.literal("chat.rename"),
    title: chatTitleSchema,
  }),
  z.strictObject({ ...chatAddress, type: z.literal("chat.delete") }),
  z.strictObject({
    ...chatAddress,
    type: z.literal("chat.setAgent"),
    agent: agentChoiceSchema,
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("chat.undo"),
    editId: itemIdSchema.nullable(),
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("edit.moveToChat"),
    editId: itemIdSchema,
  }),
  permissionAnswerMessageSchema,
  questionAnswerMessageSchema,
] as const;

export const chatServerMessageSchemas = [
  z.strictObject({
    ...versionField,
    type: z.literal("chats.listed"),
    chats: z.array(chatSummarySchema),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("chat.changed"),
    chat: chatSummarySchema,
  }),
  z.strictObject({ ...chatAddress, type: z.literal("chat.removed") }),
  z.strictObject({
    ...chatAddress,
    type: z.literal("chat.opened"),
    events: z.array(chatEventSchema),
  }),
  z.strictObject({
    ...chatAddress,
    type: z.literal("chat.event"),
    event: chatEventSchema,
  }),
  z.strictObject({
    ...turnAddress,
    type: z.literal("undo.refused"),
    editId: itemIdSchema.nullable(),
    request: z.enum(["chat.undo", "edit.moveToChat"]),
    reason: z.enum([
      "later-edits",
      "already-undone",
      "turn-running",
      "nothing-to-undo",
      "too-large",
    ]),
    paths: z.array(workspacePathSchema),
  }),
] as const;
