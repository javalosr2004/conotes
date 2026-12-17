import { z } from "zod";
import { pageIdSchema, userIdSchema, workspaceIdSchema } from "../ids";
import {
  emailSchema,
  newPasswordSchema,
  pageRoleSchema,
  personNameSchema,
  roleSchema,
  secretTokenSchema,
} from "./credentials";

const newAccountSchema = z.strictObject({
  name: personNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
});

export const setupRequestSchema = newAccountSchema.extend({
  code: z.string().trim().min(1).max(500),
});

export const signInRequestSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

export const userSchema = z.strictObject({
  id: userIdSchema,
  name: personNameSchema,
  email: emailSchema,
});

export const launchCommandSchema = z.enum(["conotes", "npx conotes"]);

export const sessionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("local"), command: launchCommandSchema }),
  z.strictObject({ kind: z.literal("signed-out"), setupNeeded: z.boolean() }),
  z.strictObject({ kind: z.literal("user"), user: userSchema }),
  z.strictObject({
    kind: z.literal("guest"),
    name: personNameSchema,
    workspaceId: workspaceIdSchema,
    pageId: pageIdSchema,
    role: pageRoleSchema,
  }),
]);

export const invitationPreviewSchema = z.strictObject({
  workspaceName: z.string().min(1).max(200),
  role: roleSchema,
  invitedBy: personNameSchema,
});

export const acceptInvitationRequestSchema = z.strictObject({
  token: secretTokenSchema,
  account: newAccountSchema.nullable(),
});

export const linkPreviewSchema = z.strictObject({
  pageTitle: z.string().max(200),
  role: pageRoleSchema,
});

export const tokenRequestSchema = z.strictObject({ token: secretTokenSchema });

export const linkTokenSchema = z.strictObject({
  linkId: z.uuid(),
  token: secretTokenSchema,
});

export const joinLinkRequestSchema = linkTokenSchema.extend({
  name: personNameSchema,
});

export const workspaceRefSchema = z.strictObject({
  workspaceId: workspaceIdSchema,
  renamedFrom: z.string().min(1).max(200).optional(),
});

export const workspaceNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  // eslint-disable-next-line no-control-regex
  .refine((name) => !/[/\\\u0000-\u001f\u007f]/.test(name), {
    error: "A workspace name cannot hold slashes or control characters",
  })
  .refine((name) => !name.startsWith("."), {
    error: "A workspace name cannot start with a dot",
  });

export const createWorkspaceRequestSchema = z.strictObject({
  name: workspaceNameSchema,
});

export const apiErrorSchema = z.strictObject({
  code: z.enum([
    "bad-request",
    "signed-out",
    "wrong-password",
    "forbidden",
    "not-found",
    "expired",
    "conflict",
    "rate-limited",
  ]),
  message: z.string().min(1).max(2000),
});

export type SetupRequest = z.infer<typeof setupRequestSchema>;
export type SignInRequest = z.infer<typeof signInRequestSchema>;
export type User = z.infer<typeof userSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type LaunchCommand = z.infer<typeof launchCommandSchema>;
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
export type AcceptInvitationRequest = z.infer<
  typeof acceptInvitationRequestSchema
>;
export type LinkPreview = z.infer<typeof linkPreviewSchema>;
export type TokenRequest = z.infer<typeof tokenRequestSchema>;
export type LinkToken = z.infer<typeof linkTokenSchema>;
export type JoinLinkRequest = z.infer<typeof joinLinkRequestSchema>;
export type CreateWorkspaceRequest = z.infer<
  typeof createWorkspaceRequestSchema
>;
export type WorkspaceRef = z.infer<typeof workspaceRefSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
