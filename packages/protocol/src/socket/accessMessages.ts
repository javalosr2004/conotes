import { z } from "zod";
import { pageIdSchema, timestampSchema, userIdSchema } from "../ids";
import {
  emailSchema,
  pageRoleSchema,
  personNameSchema,
  roleSchema,
  secretTokenSchema,
} from "../accounts/credentials";
import { versionField } from "./envelope";

const pageGrantSchema = z.strictObject({
  pageId: pageIdSchema,
  role: pageRoleSchema,
});

const personSchema = z.strictObject({
  userId: userIdSchema,
  name: personNameSchema,
  email: emailSchema,
});

export const accessClientMessageSchemas = [
  z.strictObject({ ...versionField, type: z.literal("access.list") }),
  z.strictObject({
    ...versionField,
    type: z.literal("member.add"),
    userId: userIdSchema,
    role: roleSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("member.setRole"),
    userId: userIdSchema,
    role: roleSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("member.remove"),
    userId: userIdSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("invitation.create"),
    role: roleSchema,
    email: emailSchema.nullable(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("invitation.revoke"),
    invitationId: z.uuid(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("link.create"),
    pageId: pageIdSchema,
    role: pageRoleSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("link.revoke"),
    linkId: z.uuid(),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("grant.set"),
    pageId: pageIdSchema,
    userId: userIdSchema,
    role: pageRoleSchema.nullable(),
  }),
] as const;

export const accessServerMessageSchemas = [
  z.strictObject({
    ...versionField,
    type: z.literal("access.changed"),
    members: z.array(personSchema.extend({ role: roleSchema })),
    others: z.array(personSchema),
    invitations: z.array(
      z.strictObject({
        id: z.uuid(),
        email: emailSchema.nullable(),
        role: roleSchema,
        expiresAt: timestampSchema,
      }),
    ),
    links: z.array(
      pageGrantSchema.extend({ id: z.uuid(), token: secretTokenSchema }),
    ),
    grants: z.array(pageGrantSchema.extend({ userId: userIdSchema })),
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("invitation.created"),
    invitationId: z.uuid(),
    token: secretTokenSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("link.created"),
    linkId: z.uuid(),
    token: secretTokenSchema,
  }),
  z.strictObject({
    ...versionField,
    type: z.literal("myAccess.changed"),
    role: roleSchema.nullable(),
    pages: z.array(pageGrantSchema),
  }),
] as const;
