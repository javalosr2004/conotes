import { z } from "zod";
import { chatIdSchema, pageIdSchema } from "../ids";
import {
  inboxItemSchema,
  personSchema,
  seenTargetSchema,
} from "../inbox/inbox";
import { versionField } from "./envelope";

export const inboxClientMessageSchemas = [
  z.strictObject({
    ...versionField,
    type: z.literal("seen.mark"),
    target: seenTargetSchema,
  }),
] as const;

export const inboxServerMessageSchemas = [
  z.strictObject({
    ...versionField,
    type: z.literal("inbox.changed"),
    items: z.array(
      z.strictObject({ item: inboxItemSchema, unread: z.boolean() }),
    ),
    chats: z.array(chatIdSchema),
    pages: z.array(pageIdSchema),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("people.listed"),
    people: z.array(personSchema),
  }),
] as const;
